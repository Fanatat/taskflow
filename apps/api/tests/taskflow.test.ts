import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AdminUsers, ApiKey, Comment, Task, TaskDetail, User } from '@taskflow/shared'
import { createApp } from '../src/app'
import { initialize } from '../src/migrate'
import * as schema from '../src/schema'

const client = new PGlite()
const db = drizzle(client, { schema })
const origin = 'https://fanatat.github.io'
const app = createApp({
  database: async () => db,
  secret: () => 'isolated-test-taskflow-long-signing-secret',
  origins: [origin],
})

type Auth = { user: User; token: string }
let admin: Auth
let member: Auth

function call(path: string, method = 'GET', token?: string, value?: unknown) {
  const headers = new Headers()
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (value !== undefined) headers.set('Content-Type', 'application/json')
  return app.request('/api' + path, { method, headers, body: value === undefined ? undefined : JSON.stringify(value) })
}

async function expectJson<T>(response: Response, status = 200) {
  const json = await response.json() as T
  expect(response.status, JSON.stringify(json)).toBe(status)
  return json
}

function login(email: string, password: string) {
  return call('/auth/login', 'POST', undefined, { email, password })
}

beforeAll(async () => {
  await initialize(db)
  await initialize(db)
  admin = await expectJson<Auth>(await login('admin@taskflow.ru', 'Admin123!'))
  member = await expectJson<Auth>(await login('maria@taskflow.ru', 'Member123!'))
}, 15000)

afterAll(() => client.close())

describe('Авторизация и права', () => {
  it('проверяет health, CORS и отклоняет запросы без действующей сессии', async () => {
    expect(await expectJson(await call('/health'))).toEqual({ status: 'ok', database: 'ok' })
    expect((await call('/columns')).status).toBe(401)
    expect((await call('/columns', 'GET', 'bad-token')).status).toBe(401)
    const preflight = await app.request('/api/tasks', {
      method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'authorization' },
    })
    expect(preflight.status).toBe(204)
    expect(preflight.headers.get('access-control-allow-origin')).toBe(origin)
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Authorization')
    const foreign = await app.request('/api/health', { headers: { Origin: 'https://example.com' } })
    expect(foreign.headers.has('access-control-allow-origin')).toBe(false)
  })

  it('выдаёт JWT для обеих ролей, скрывает хеши и отзывает сессии на выходе', async () => {
    expect(admin.user).toMatchObject({ role: 'ADMIN', email: 'admin@taskflow.ru' })
    expect(member.user.role).toBe('MEMBER')
    expect(admin.user).not.toHaveProperty('passwordHash')
    const badCredentials = await expectJson<{ error: { message: string } }>(await login('admin@taskflow.ru', 'wrong'), 401)
    expect(await expectJson(await login('missing@taskflow.ru', 'wrong'), 401)).toEqual(badCredentials)
    const another = await expectJson<Auth>(await login('maria@taskflow.ru', 'Member123!'))
    expect(await expectJson<User>(await call('/auth/me', 'GET', another.token))).toEqual(member.user)
    expect((await call('/auth/logout', 'POST', another.token)).status).toBe(204)
    expect((await call('/auth/me', 'GET', another.token)).status).toBe(401)
  })

  it('защищает админские операции и чужие комментарии на сервере', async () => {
    const restricted = [
      ['POST', '/users'], ['PATCH', '/users/u2'], ['DELETE', '/users/u2'],
      ['GET', '/api-keys'], ['POST', '/api-keys'], ['DELETE', '/api-keys/demo-key'],
      ['DELETE', '/tasks/t9'], ['DELETE', '/comments/c1'],
    ] as const
    for (const [method, path] of restricted) expect((await call(path, method, member.token)).status).toBe(403)
    expect(await expectJson(await call('/users', 'GET', member.token))).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: 'u2', name: 'Мария Козлова' })]),
    )
    const list = await expectJson<Record<string, unknown>[]>(await call('/users', 'GET', member.token))
    expect(list.every(item => !('email' in item) && !('role' in item))).toBe(true)
  })

  it('управляет пользователями, предотвращает самоблокировку и инвалидирует сессии отключённых', async () => {
    for (const patch of [{ role: 'MEMBER' }, { isActive: false }]) {
      expect((await call('/users/u1', 'PATCH', admin.token, patch)).status).toBe(400)
    }
    expect((await call('/users/u1', 'DELETE', admin.token)).status).toBe(400)
    const input = { name: 'Тестовый пользователь', email: 'Test@taskflow.ru', password: 'Test12345!', role: 'MEMBER' }
    const created = await expectJson<User>(await call('/users', 'POST', admin.token, input), 201)
    const path = '/users/' + created.id
    expect((await call('/users', 'POST', admin.token, input)).status).toBe(409)
    expect((await call(path, 'PATCH', admin.token, { email: 'admin@taskflow.ru' })).status).toBe(409)
    const signedIn = await expectJson<Auth>(await login(created.email, input.password))
    await expectJson(await call(path, 'PATCH', admin.token, { role: 'ADMIN' }))
    const { metrics } = await expectJson<AdminUsers>(await call('/users', 'GET', admin.token))
    expect(metrics).toMatchObject({ totalUsers: 5, adminCount: 2, activeApiKeys: 1 })
    expect((await call('/users/u1', 'PATCH', admin.token, { role: 'MEMBER' })).status).toBe(400)
    await expectJson(await call(path, 'PATCH', admin.token, { isActive: false }))
    expect((await login(created.email, input.password)).status).toBe(403)
    expect((await call('/auth/me', 'GET', signedIn.token)).status).toBe(401)
    await expectJson(await call(path, 'PATCH', admin.token, { isActive: true, role: 'MEMBER' }))
    expect((await call('/auth/me', 'GET', signedIn.token)).status).toBe(401)
    expect((await call(path, 'DELETE', admin.token)).status).toBe(204)
  })
})

describe('Задачи, архив и интеграции', () => {
  it('возвращает структурированные ошибки валидации', async () => {
    for (const [field, value] of [
      ['title', '  '], ['dueDate', '2026-02-30'], ['dueDate', 'tomorrow'],
      ['assigneeId', 'unknown'], ['columnId', 'unknown'],
    ]) {
      const result = await expectJson<{ error: { code: string; details: Record<string, string[]> } }>(
        await call('/tasks', 'POST', member.token, { title: 'Проверка', [field]: value }), 400,
      )
      expect(result.error.code).toBe('VALIDATION_ERROR')
      expect(result.error.details[field]).toHaveLength(1)
    }
    expect((await call('/tasks/t1/comments', 'POST', member.token, { body: ' ' })).status).toBe(400)
    expect((await call('/tasks/t1/move', 'PATCH', member.token, { columnId: 'col_done', position: -1 })).status).toBe(400)
    expect((await call('/tasks?archived=no', 'GET', member.token)).status).toBe(400)
    expect((await call('/tasks/unknown', 'GET', member.token)).status).toBe(404)
  })

  it('сохраняет порядок при создании, конкурирующих переносах, архивировании и восстановлении', async () => {
    const created = await expectJson<Task>(await call('/tasks', 'POST', member.token, {
      title: '  Проверить релиз  ', description: 'Проверка 100% результата БД',
      columnSlug: 'todo', assigneeId: 'u2', dueDate: '2026-12-15', tag: 'Тестирование',
    }), 201)
    const path = '/tasks/' + created.id
    expect(created).toMatchObject({ title: 'Проверить релиз', position: 3, dueDate: '2026-12-15T00:00:00.000Z' })
    await expectJson<Task>(await call(path, 'PATCH', member.token, { title: 'Сверить релиз', dueDate: null }))
    const filtered = await expectJson<Task[]>(await call('/tasks?search=100%25&assigneeId=u2&tag=Тестирование', 'GET', member.token))
    expect(filtered.map(task => task.id)).toEqual([created.id])
    await expectJson<Task>(await call(path + '/move', 'PATCH', member.token, { columnId: 'col_todo', position: 0 }))
    const moves = await Promise.all([
      call(path + '/move', 'PATCH', member.token, { columnId: 'col_review', position: 0 }),
      call('/tasks/t5/move', 'PATCH', admin.token, { columnId: 'col_review', position: 0 }),
    ])
    for (const response of moves) await expectJson<Task>(response)
    const review = await expectJson<Task[]>(await call('/tasks?columnSlug=review', 'GET', member.token))
    expect(review.map(task => task.position)).toEqual([0, 1, 2])
    expect(review.map(task => task.id)).toEqual(expect.arrayContaining(['t5', 't6', created.id]))
    await expectJson<Task>(await call('/tasks/t5', 'PATCH', member.token, { columnId: 'col_in_progress' }))

    const comment = await expectJson<Comment>(await call(path + '/comments', 'POST', member.token, { body: 'Готово к проверке' }), 201)
    const full = await expectJson<TaskDetail>(await call(path, 'GET', member.token))
    expect(full).toMatchObject({ title: 'Сверить релиз', _count: { comments: 1 }, comments: [
      expect.objectContaining({ author: expect.objectContaining({ id: member.user.id }) }),
    ] })
    const archive = await expectJson<Task>(await call(path + '/archive', 'POST', member.token))
    expect(archive.isArchived).toBe(true)
    const retry = await expectJson<Task>(await call(path + '/archive', 'POST', member.token))
    expect(retry.archivedAt).toBe(archive.archivedAt)
    const active = await expectJson<Task[]>(await call('/tasks?columnSlug=review', 'GET', member.token))
    expect(active.map(task => task.id)).not.toContain(created.id)
    expect(active.map(task => task.position)).toEqual([0])
    const archived = await expectJson<Task[]>(await call('/tasks?archived=true', 'GET', member.token))
    expect(archived.map(task => task.id)).toContain(created.id)
    const restored = await expectJson<Task>(await call(path + '/restore', 'POST', member.token))
    expect(restored).toMatchObject({ columnId: 'col_review', position: 1, isArchived: false, archivedAt: null })
    expect((await call('/comments/' + comment.id, 'DELETE', member.token)).status).toBe(204)
    expect(await expectJson(await call(path + '/comments', 'GET', member.token))).toEqual([])
    expect((await call(path, 'DELETE', admin.token)).status).toBe(400)
    await expectJson(await call(path + '/archive', 'POST', member.token))
    expect((await call(path, 'DELETE', admin.token)).status).toBe(204)
    expect((await call(path, 'GET', admin.token)).status).toBe(404)
  })

  it('показывает API-ключ один раз, отмечает использование и отзывает его', async () => {
    const created = await expectJson<ApiKey & { plainKey: string }>(await call('/api-keys', 'POST', admin.token, { name: 'Проверка интеграции' }), 201)
    expect(created.plainKey).toMatch(/^tf_live_[a-f0-9]{64}$/)
    expect(created).not.toHaveProperty('keyHash')
    const task = await expectJson<Task>(await call('/tasks', 'POST', created.plainKey, { title: 'Из интеграции' }), 201)
    const path = '/tasks/' + task.id
    await expectJson(await call(path + '/move', 'PATCH', created.plainKey, { columnId: 'col_done', position: 0 }))
    await expectJson(await call(path + '/comments', 'POST', created.plainKey, { body: 'Через HTTP API' }), 201)
    const list = await expectJson<ApiKey[]>(await call('/api-keys', 'GET', admin.token))
    const entry = list.find(key => key.id === created.id)
    expect(entry?.lastUsedAt).toBeTruthy()
    expect(entry).not.toHaveProperty('plainKey')
    expect(entry).not.toHaveProperty('keyHash')
    await expectJson(await call(path + '/archive', 'POST', created.plainKey))
    expect((await call(path, 'DELETE', admin.token)).status).toBe(204)
    expect((await call('/api-keys/' + created.id, 'DELETE', admin.token)).status).toBe(204)
    expect((await call('/tasks', 'GET', created.plainKey)).status).toBe(401)
  })
})
