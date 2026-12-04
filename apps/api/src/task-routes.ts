import { randomUUID } from 'node:crypto'
import { and, count, eq, ilike, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { Hono } from 'hono'
import { commentSchema, moveSchema, taskCreateSchema, taskQuerySchema, taskUpdateSchema } from '@taskflow/shared'
import { requireAdmin } from './auth'
import { type Db, lockChanges, type Transaction } from './db'
import { type AppEnv, forbidden, invalid, jsonBody, notFound, validate } from './http'
import { avatarFields, columns, comments, tasks, users } from './schema'

type DbReader = Db | Transaction
const assignees = alias(users, 'assignee')
const taskRow = (db: DbReader) => db.select({
  task: tasks, column: columns,
  assignee: { id: assignees.id, name: assignees.name, avatarColor: assignees.avatarColor },
  commentCount: sql<number>`(select count(*)::int from ${comments} where ${comments.taskId} = ${tasks.id})`,
}).from(tasks).innerJoin(columns, eq(tasks.columnId, columns.id)).leftJoin(assignees, eq(tasks.assigneeId, assignees.id))

function taskDto(row: Awaited<ReturnType<typeof taskRow>>[number]) {
  const { task, column, assignee, commentCount } = row
  return { ...task, column, assignee, _count: { comments: commentCount } }
}

async function taskById(db: DbReader, id: string) {
  const [task] = await db.select().from(tasks).where(eq(tasks.id, id))
  if (!task) throw notFound('Задача не найдена')
  return task
}

async function taskInfo(db: DbReader, id: string) {
  const [row] = await taskRow(db).where(eq(tasks.id, id))
  if (!row) throw notFound('Задача не найдена')
  return taskDto(row)
}

function commentRows(db: DbReader) {
  return db.select({ comment: comments, author: avatarFields }).from(comments)
    .innerJoin(users, eq(comments.authorId, users.id))
}

async function taskComments(db: DbReader, taskId: string) {
  const rows = await commentRows(db).where(eq(comments.taskId, taskId)).orderBy(comments.createdAt, comments.id)
  return rows.map(({ comment, author }) => ({ ...comment, author }))
}

async function hasAssignee(db: Transaction, assigneeId: string | null | undefined) {
  if (!assigneeId) return
  const [assignee] = await db.select({ id: users.id }).from(users).where(eq(users.id, assigneeId))
  if (!assignee) throw invalid('Исполнитель не найден', 'assigneeId')
}

async function getColumn(db: Transaction, columnId?: string, columnSlug: typeof columns.$inferSelect.slug = 'todo') {
  const [column] = await db.select().from(columns).where(
    columnId ? eq(columns.id, columnId) : eq(columns.slug, columnSlug),
  )
  if (!column) throw invalid('Колонка не найдена', columnId ? 'columnId' : 'columnSlug')
  return column
}

async function activeIds(db: Transaction, columnId: string, omit?: string) {
  const rows = await db.select({ id: tasks.id }).from(tasks)
    .where(and(eq(tasks.columnId, columnId), eq(tasks.isArchived, false)))
    .orderBy(tasks.position, tasks.id)
  return rows.map(row => row.id).filter(id => id !== omit)
}

async function savePositions(db: Transaction, ids: string[], columnId: string) {
  if (!ids.length) return
  const positions = sql.join(ids.map((id, position) => sql`(${id}::text, ${position}::integer)`), sql.raw(', '))
  await db.execute(sql`
    update tasks
    set position = ranked.position, column_id = ${columnId}
    from (values ${positions}) as ranked(id, position)
    where tasks.id = ranked.id
      and (tasks.position <> ranked.position or tasks.column_id <> ${columnId})
  `)
}

async function move(db: Transaction, task: typeof tasks.$inferSelect, columnId: string, position?: number) {
  if (task.isArchived) throw invalid('Сначала восстановите задачу из архива')
  await getColumn(db, columnId)
  const target = await activeIds(db, columnId, task.id)
  target.splice(position ?? target.length, 0, task.id)
  if (task.columnId !== columnId) {
    await savePositions(db, await activeIds(db, task.columnId, task.id), task.columnId)
  }
  await savePositions(db, target, columnId)
}

export const taskRoutes = new Hono<AppEnv>()
taskRoutes.get('/columns', async c => c.json(await c.get('db').select().from(columns).orderBy(columns.position)))
taskRoutes.get('/tasks', async c => {
  const query = validate(taskQuerySchema, c.req.query())
  const columnSlug = query.columnSlug ?? query.status
  const search = query.search ? '%' + query.search.replace(/[\\%_]/g, '\\$&') + '%' : undefined
  const rows = await taskRow(c.get('db')).where(and(
    query.archived === 'all' ? undefined : eq(tasks.isArchived, query.archived === 'true'),
    query.columnId ? eq(tasks.columnId, query.columnId) : undefined,
    columnSlug ? eq(columns.slug, columnSlug) : undefined,
    query.assigneeId ? eq(tasks.assigneeId, query.assigneeId) : undefined,
    query.tag ? eq(tasks.tag, query.tag) : undefined,
    search ? or(ilike(tasks.title, search), ilike(tasks.description, search)) : undefined,
  )).orderBy(columns.position, tasks.position, tasks.id)
  return c.json(rows.map(taskDto))
})

taskRoutes.post('/tasks', async c => {
  const { columnId, columnSlug, dueDate, ...input } = await jsonBody(c, taskCreateSchema)
  const id = randomUUID()
  const task = await c.get('db').transaction(async tx => {
    await lockChanges(tx)
    await hasAssignee(tx, input.assigneeId)
    const column = await getColumn(tx, columnId, columnSlug)
    const [active] = await tx.select({ count: count() }).from(tasks)
      .where(and(eq(tasks.columnId, column.id), eq(tasks.isArchived, false)))
    await tx.insert(tasks).values({
      ...input, id, columnId: column.id, position: active.count,
      creatorId: c.get('actor').id, dueDate: dueDate ? new Date(dueDate) : null,
    })
    return taskInfo(tx, id)
  })
  return c.json(task, 201)
})

taskRoutes.get('/tasks/:id', async c => {
  const db = c.get('db')
  const id = c.req.param('id')
  const task = await taskInfo(db, id)
  return c.json({ ...task, comments: await taskComments(db, id) })
})

taskRoutes.patch('/tasks/:id', async c => {
  const { columnId, dueDate, ...patch } = await jsonBody(c, taskUpdateSchema)
  const id = c.req.param('id')
  return c.json(await c.get('db').transaction(async tx => {
    await lockChanges(tx)
    const task = await taskById(tx, id)
    if (task.isArchived) throw invalid('Сначала восстановите задачу из архива')
    await hasAssignee(tx, patch.assigneeId)
    if (columnId && columnId !== task.columnId) await move(tx, task, columnId)
    await tx.update(tasks).set({
      ...patch, dueDate: dueDate === undefined ? undefined : dueDate ? new Date(dueDate) : null,
      updatedAt: new Date(),
    }).where(eq(tasks.id, id))
    return taskInfo(tx, id)
  }))
})

taskRoutes.patch('/tasks/:id/move', async c => {
  const { columnId, position } = await jsonBody(c, moveSchema)
  const id = c.req.param('id')
  return c.json(await c.get('db').transaction(async tx => {
    await lockChanges(tx)
    const task = await taskById(tx, id)
    await move(tx, task, columnId, position)
    await tx.update(tasks).set({ updatedAt: new Date() }).where(eq(tasks.id, id))
    return taskInfo(tx, id)
  }))
})

taskRoutes.post('/tasks/:id/archive', async c => {
  const id = c.req.param('id')
  return c.json(await c.get('db').transaction(async tx => {
    await lockChanges(tx)
    const task = await taskById(tx, id)
    if (!task.isArchived) {
      const now = new Date()
      await tx.update(tasks).set({ isArchived: true, archivedAt: now, updatedAt: now }).where(eq(tasks.id, id))
      await savePositions(tx, await activeIds(tx, task.columnId), task.columnId)
    }
    return taskInfo(tx, id)
  }))
})

taskRoutes.post('/tasks/:id/restore', async c => {
  const id = c.req.param('id')
  return c.json(await c.get('db').transaction(async tx => {
    await lockChanges(tx)
    const task = await taskById(tx, id)
    if (task.isArchived) {
      const active = await activeIds(tx, task.columnId)
      await tx.update(tasks).set({
        isArchived: false, archivedAt: null, position: active.length, updatedAt: new Date(),
      }).where(eq(tasks.id, id))
    }
    return taskInfo(tx, id)
  }))
})

taskRoutes.delete('/tasks/:id', requireAdmin, async c => {
  const id = c.req.param('id')
  await c.get('db').transaction(async tx => {
    await lockChanges(tx)
    const task = await taskById(tx, id)
    if (!task.isArchived) throw invalid('Сначала архивируйте задачу')
    await tx.delete(tasks).where(eq(tasks.id, id))
  })
  return c.body(null, 204)
})

taskRoutes.get('/tasks/:id/comments', async c => {
  const id = c.req.param('id')
  const db = c.get('db')
  await taskById(db, id)
  return c.json(await taskComments(db, id))
})

taskRoutes.post('/tasks/:id/comments', async c => {
  const { body } = await jsonBody(c, commentSchema)
  const taskId = c.req.param('id')
  const id = randomUUID()
  const result = await c.get('db').transaction(async tx => {
    await lockChanges(tx)
    const task = await taskById(tx, taskId)
    if (task.isArchived) throw invalid('Сначала восстановите задачу из архива')
    await tx.insert(comments).values({ id, taskId, body, authorId: c.get('actor').id })
    const [row] = await commentRows(tx).where(eq(comments.id, id))
    return { ...row.comment, author: row.author }
  })
  return c.json(result, 201)
})

taskRoutes.delete('/comments/:id', async c => {
  const id = c.req.param('id')
  const actor = c.get('actor')
  await c.get('db').transaction(async tx => {
    await lockChanges(tx)
    const [comment] = await tx.select().from(comments).where(eq(comments.id, id))
    if (!comment) throw notFound('Комментарий не найден')
    if (comment.authorId !== actor.id && actor.role !== 'ADMIN') throw forbidden()
    await tx.delete(comments).where(eq(comments.id, id))
  })
  return c.body(null, 204)
})
