import { sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { adminRoutes } from './admin-routes'
import { auth } from './auth'
import type { Db } from './db'
import { type AppEnv, ApiError, notFound } from './http'
import { taskRoutes } from './task-routes'

export interface AppOptions {
  database: () => Promise<Db>
  secret: () => string
  origins: string[]
  protectDemo?: boolean
}

export function createApp(options: AppOptions) {
  const app = new Hono<AppEnv>()
  const api = new Hono<AppEnv>()
  const origins = new Set(options.origins)
  const authentication = auth(() => {
    const secret = options.secret()
    if (new TextEncoder().encode(secret).length < 32) throw new Error('JWT_SECRET: expected at least 32 bytes')
    return new TextEncoder().encode(secret)
  })

  api.onError((error, c) => {
    if (error instanceof ApiError) {
      return c.json({ error: { code: error.code, message: error.message, details: error.details } }, error.status)
    }
    const source = 'cause' in error && error.cause instanceof Error ? error.cause : error
    const code = 'code' in source && typeof source.code === 'string' ? source.code : source.name
    console.error('TaskFlow API', c.req.method, c.req.path, code)
    if (code === '23503') {
      return c.json({ error: { code: 'REFERENCE_CONFLICT', message: 'Связанная запись больше недоступна' } }, 409)
    }
    return c.json({ error: { code: 'INTERNAL_ERROR', message: 'Ошибка сервера. Повторите попытку.' } }, 500)
  })

  api.use('*', cors({
    origin: origin => origins.has(origin) ? origin : null,
    allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  }))

  api.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    c.header('X-Content-Type-Options', 'nosniff')
    await next()
  })
  api.use('*', bodyLimit({ maxSize: 131072, onError: () => {
    throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Запрос слишком большой')
  } }))

  api.get('/health', async c => {
    try {
      const db = await options.database()
      await db.execute(sql.raw('select 1'))
      return c.json({ status: 'ok', database: 'ok' })
    } catch (error) {
      console.error('TaskFlow database unavailable', error instanceof Error ? error.name : 'unknown')
      return c.json({ status: 'unavailable', database: 'unavailable', error: {
        code: 'DATABASE_UNAVAILABLE', message: 'База данных недоступна',
      } }, 503)
    }
  })

  api.use('*', async (c, next) => {
    try {
      c.set('db', await options.database())
    } catch {
      throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'База данных недоступна')
    }
    await next()
  })
  api.route('/auth', authentication.publicRoutes)
  api.use('*', authentication.requireAuth)
  api.route('/auth', authentication.privateRoutes)
  api.route('/', taskRoutes)
  api.route('/', adminRoutes(options.protectDemo ?? false))
  api.all('*', () => { throw notFound('Маршрут не найден') })

  app.get('/', c => c.json({ name: 'TaskFlow API', health: '/api/health' }))
  app.route('/api', api)
  app.notFound(c => c.json({ error: { code: 'NOT_FOUND', message: 'Маршрут не найден' } }, 404))
  return app
}
