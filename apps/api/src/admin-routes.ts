import { randomInt, randomUUID } from 'node:crypto'
import { hash } from 'bcryptjs'
import { and, count, desc, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { demoAccounts, keyCreateSchema, userCreateSchema, userUpdateSchema } from '@taskflow/shared'
import { requireAdmin } from './auth'
import { lockChanges, type Transaction } from './db'
import { type AppEnv, ApiError, forbidden, invalid, jsonBody, notFound } from './http'
import { apiKeyFields, apiKeys, avatarFields, sessions, userFields, users } from './schema'
import { hashKey, keyMetadata, newKey } from './security'

async function findUser(tx: Transaction, id: string) {
  const [user] = await tx.select(userFields).from(users).where(eq(users.id, id))
  if (!user) throw notFound('Пользователь не найден')
  return user
}

async function lockAdmin(tx: Transaction, id: string) {
  await lockChanges(tx)
  const actor = await findUser(tx, id)
  if (actor.role !== 'ADMIN' || !actor.isActive) throw forbidden()
}

async function ensureOtherAdmin(tx: Transaction, target: typeof users.$inferSelect.id) {
  const admins = await tx.select({ id: users.id }).from(users).where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)))
  if (!admins.some(user => user.id !== target)) throw invalid('В системе должен остаться активный администратор')
}

async function checkEmail(tx: Transaction, email: string, id?: string) {
  const [duplicate] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email))
  if (duplicate && duplicate.id !== id) {
    throw new ApiError(409, 'EMAIL_CONFLICT', 'Этот email уже используется', { email: ['Этот email уже используется'] })
  }
}

export function adminRoutes(protectDemo: boolean) {
  const app = new Hono<AppEnv>()
  const demoIds = new Set<string>(demoAccounts.map(account => account.id))
  const colors = ['#4F46E5', '#DB2777', '#0369A1', '#047857', '#B45309', '#7C3AED']
  const protect = (id: string) => {
    if (protectDemo && demoIds.has(id)) throw invalid('Демонстрационная учётная запись защищена')
  }

  app.get('/users', async c => {
    const db = c.get('db')
    if (c.get('actor').role !== 'ADMIN') {
      return c.json(await db.select(avatarFields).from(users).where(eq(users.isActive, true)).orderBy(users.name))
    }
    const [list, [keys]] = await Promise.all([
      db.select(userFields).from(users).orderBy(users.createdAt, users.id),
      db.select({ count: count() }).from(apiKeys).where(eq(apiKeys.isActive, true)),
    ])
    return c.json({
      users: list,
      metrics: { totalUsers: list.length, adminCount: list.filter(u => u.role === 'ADMIN').length, activeApiKeys: keys.count },
    })
  })

  app.post('/users', requireAdmin, async c => {
    const { password, ...input } = await jsonBody(c, userCreateSchema)
    const passwordHash = await hash(password, 10)
    const [user] = await c.get('db').transaction(async tx => {
      await lockAdmin(tx, c.get('actor').id)
      await checkEmail(tx, input.email)
      return tx.insert(users).values({
        ...input, passwordHash, id: randomUUID(), avatarColor: colors[randomInt(colors.length)],
      }).returning(userFields)
    })
    return c.json(user, 201)
  })

  app.patch('/users/:id', requireAdmin, async c => {
    const { password, ...input } = await jsonBody(c, userUpdateSchema)
    const passwordHash = password ? await hash(password, 10) : undefined
    const id = c.req.param('id')
    const actor = c.get('actor')
    const [user] = await c.get('db').transaction(async tx => {
      await lockAdmin(tx, actor.id)
      const target = await findUser(tx, id)
      const locking = input.role === 'MEMBER' || input.isActive === false
      if (id === actor.id && locking) throw invalid('Нельзя снять с себя роль администратора или отключить свой аккаунт')
      if (locking && target.role === 'ADMIN' && target.isActive) await ensureOtherAdmin(tx, id)
      protect(id)
      if (input.email) await checkEmail(tx, input.email, id)
      if (passwordHash || input.isActive === false) await tx.delete(sessions).where(eq(sessions.userId, id))
      return tx.update(users).set({ ...input, passwordHash, updatedAt: new Date() })
        .where(eq(users.id, id)).returning(userFields)
    })
    return c.json(user)
  })

  app.delete('/users/:id', requireAdmin, async c => {
    const id = c.req.param('id')
    const actor = c.get('actor')
    await c.get('db').transaction(async tx => {
      await lockAdmin(tx, actor.id)
      if (id === actor.id) throw invalid('Нельзя удалить собственную учётную запись')
      const target = await findUser(tx, id)
      if (target.role === 'ADMIN' && target.isActive) await ensureOtherAdmin(tx, id)
      protect(id)
      await tx.delete(users).where(eq(users.id, id))
    })
    return c.body(null, 204)
  })

  app.get('/api-keys', requireAdmin, async c => {
    return c.json(await c.get('db').select(apiKeyFields).from(apiKeys).orderBy(desc(apiKeys.createdAt)))
  })

  app.post('/api-keys', requireAdmin, async c => {
    const { name } = await jsonBody(c, keyCreateSchema)
    const plainKey = newKey()
    const [key] = await c.get('db').transaction(async tx => {
      const actor = c.get('actor')
      await lockAdmin(tx, actor.id)
      return tx.insert(apiKeys).values({
        id: randomUUID(), name, ...keyMetadata(plainKey), keyHash: hashKey(plainKey), createdById: actor.id,
      }).returning(apiKeyFields)
    })
    return c.json({ ...key, plainKey }, 201)
  })

  app.delete('/api-keys/:id', requireAdmin, async c => {
    const id = c.req.param('id')
    await c.get('db').transaction(async tx => {
      await lockAdmin(tx, c.get('actor').id)
      const [key] = await tx.update(apiKeys).set({ isActive: false }).where(eq(apiKeys.id, id)).returning({ id: apiKeys.id })
      if (!key) throw notFound('API-ключ не найден')
    })
    return c.body(null, 204)
  })

  return app
}
