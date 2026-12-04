import type { Context } from 'hono'
import type { z } from 'zod'
import type { Db } from './db'
import type { userFields } from './schema'
import type { InferSelectModel } from 'drizzle-orm'
import type { users } from './schema'

export type Identity = Pick<InferSelectModel<typeof users>, keyof typeof userFields>
export type AppEnv = { Variables: { db: Db; actor: Identity; sessionId?: string } }

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 500 | 503

export class ApiError extends Error {
  constructor(
    readonly status: ErrorStatus,
    readonly code: string,
    message: string,
    readonly details?: Record<string, string[] | undefined>,
  ) {
    super(message)
  }
}

export function forbidden(message = 'Доступ запрещён') {
  return new ApiError(403, 'FORBIDDEN', message)
}

export function notFound(message = 'Запись не найдена') {
  return new ApiError(404, 'NOT_FOUND', message)
}

export function invalid(message: string, field?: string) {
  return new ApiError(400, 'VALIDATION_ERROR', message, field ? { [field]: [message] } : undefined)
}

export function unauthorized(message = 'Войдите в систему') {
  return new ApiError(401, 'UNAUTHORIZED', message)
}

export function validate<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input)
  if (result.success) return result.data
  const details: Record<string, string[]> = Object.create(null)
  for (const issue of result.error.issues) {
    const field = issue.path.length ? issue.path.join('.') : '_'
    ;(details[field] ??= []).push(issue.message)
  }
  throw new ApiError(400, 'VALIDATION_ERROR', Object.values(details)[0]?.[0] ?? 'Некорректные данные запроса', details)
}

export async function jsonBody<T extends z.ZodType>(c: Context<AppEnv>, schema: T): Promise<z.output<T>> {
  let input: unknown
  try {
    input = await c.req.json()
  } catch {
    throw invalid('Ожидается корректный JSON')
  }
  return validate(schema, input)
}
