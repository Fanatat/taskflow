import { randomUUID } from 'node:crypto'
import { compare } from 'bcryptjs'
import { and, eq, gt, lte } from 'drizzle-orm'
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { jwtVerify, SignJWT } from 'jose'
import { loginSchema } from '@taskflow/shared'
import { lockChanges } from './db'
import { type AppEnv, forbidden, jsonBody, unauthorized } from './http'
import { apiKeys, sessions, userFields, users } from './schema'
import { hashKey } from './security'

const issuer = 'taskflow'
const dummyHash = '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy'

export function auth(secret: () => Uint8Array) {
  const publicRoutes = new Hono<AppEnv>()
  publicRoutes.post('/login', async c => {
    const input = await jsonBody(c, loginSchema)
    const db = c.get('db')
    const [account] = await db.select({ ...userFields, passwordHash: users.passwordHash })
      .from(users).where(eq(users.email, input.email))
    const valid = await compare(input.password, account?.passwordHash ?? dummyHash)
    if (!account || !valid) throw unauthorized('Неверный email или пароль')

    const now = new Date()
    const expires = new Date(now.getTime() + (input.rememberMe ? 30 * 24 : 12) * 3_600_000)
    const sessionId = randomUUID()
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' })
      .setIssuer(issuer).setAudience(issuer).setIssuedAt().setSubject(account.id)
      .setJti(sessionId).setExpirationTime(Math.floor(expires.getTime() / 1000)).sign(secret())
    const user = await db.transaction(async tx => {
      await lockChanges(tx)
      const [current] = await tx.select(userFields).from(users)
        .where(and(eq(users.id, account.id), eq(users.passwordHash, account.passwordHash), eq(users.email, input.email)))
      if (!current) throw unauthorized('Неверный email или пароль')
      if (!current.isActive) throw forbidden('Учётная запись отключена. Обратитесь к администратору')
      await tx.delete(sessions).where(lte(sessions.expiresAt, now))
      await tx.insert(sessions).values({ id: sessionId, userId: current.id, expiresAt: expires })
      return current
    })
    return c.json({ user, token, expiresAt: expires })
  })

  const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
    const token = c.req.header('Authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1]
    if (!token || token.length > 4096) throw unauthorized()
    const db = c.get('db')
    if (token.startsWith('tf_live_')) {
      const [entry] = await db.select({ id: apiKeys.id, actor: userFields }).from(apiKeys)
        .innerJoin(users, eq(users.id, apiKeys.createdById))
        .where(and(eq(apiKeys.keyHash, hashKey(token)), eq(apiKeys.isActive, true), eq(users.isActive, true)))
      if (!entry) throw unauthorized()
      await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, entry.id))
      c.set('actor', entry.actor)
    } else {
      const signingKey = secret()
      const verified = await jwtVerify(token, signingKey, {
        issuer, audience: issuer, algorithms: ['HS256'],
      }).catch(() => null)
      const { jti, sub } = verified?.payload ?? {}
      if (!jti || !sub) throw unauthorized()
      const [user] = await db.select(userFields).from(sessions).innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.id, jti), eq(users.id, sub), gt(sessions.expiresAt, new Date()), eq(users.isActive, true)))
      if (!user) throw unauthorized()
      c.set('actor', user)
      c.set('sessionId', jti)
    }
    await next()
  })

  const privateRoutes = new Hono<AppEnv>()
  privateRoutes.get('/me', c => c.json(c.get('actor')))
  privateRoutes.post('/logout', async c => {
    const id = c.get('sessionId')
    if (id) await c.get('db').delete(sessions).where(eq(sessions.id, id))
    return c.body(null, 204)
  })

  return { publicRoutes, privateRoutes, requireAuth }
}

export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (c.get('actor').role !== 'ADMIN') throw forbidden()
  await next()
})
