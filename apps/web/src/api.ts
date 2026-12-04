const configuredBase = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '') as string | undefined
export const apiBase = configuredBase || (import.meta.env.DEV ? 'http://localhost:8787' : '')

const key = 'taskflow.session'

export function getToken() {
  return sessionStorage.getItem(key) || localStorage.getItem(key)
}

export function saveToken(token: string | null, remember = false) {
  sessionStorage.removeItem(key)
  localStorage.removeItem(key)
  if (token) (remember ? localStorage : sessionStorage).setItem(key, token)
}

export class RequestError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Операцию не удалось выполнить'
}

interface Options {
  method?: string
  body?: unknown
  anonymous?: boolean
}

export async function request<T>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', body, anonymous } = options
  if (!apiBase) throw new RequestError(503, 'Сервер TaskFlow ещё не подключён.')
  const token = anonymous ? null : getToken()
  const headers = new Headers({ Accept: 'application/json' })
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  let response: Response
  try {
    response = await fetch(apiBase + '/api' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new RequestError(0, 'Не удалось связаться с сервером. Проверьте соединение и повторите попытку.')
  }

  if (response.status === 204) return undefined as T
  const data = await response.json().catch(() => undefined)
  if (!response.ok) {
    if (response.status === 401 && token && getToken() === token) {
      saveToken(null)
      window.dispatchEvent(new Event('taskflow:expired'))
    }
    throw new RequestError(response.status, data?.error?.message || 'Сервер вернул ошибку. Повторите попытку.')
  }
  if (data === undefined) throw new RequestError(response.status, 'Сервер вернул неожиданный ответ.')
  return data as T
}
