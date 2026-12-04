import { Archive, Check, ChevronDown, CircleAlert, Columns3, LoaderCircle, Search, X } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { AdminUsers, AvatarUser, Role, Tag } from '@taskflow/shared'
import { errorMessage, request } from './api'

export const roleNames: Record<Role, string> = { ADMIN: 'Администратор', MEMBER: 'Участник' }
export const roleClass = (role: Role) => role.toLowerCase()

export function Logo() {
  return <div className="brand"><span className="brand-mark"><Columns3 size={23} strokeWidth={2.25} /></span>TaskFlow</div>
}

export function Avatar({ user, size = 32 }: { user: AvatarUser | null; size?: number }) {
  const initials = user?.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
  return <span className="avatar" style={{ backgroundColor: user?.avatarColor, width: size, height: size }} title={user?.name || 'Без исполнителя'} aria-hidden="true">{initials || '—'}</span>
}

export function SearchBox({ value, onChange, label = 'Поиск', placeholder = 'Поиск...' }: {
  value: string; onChange: (value: string) => void; label?: string; placeholder?: string
}) {
  return <label className="searchbox">
    <Search size={18} aria-hidden />
    <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} />
  </label>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>
}

export function Select({ children, className = '', ...props }: React.ComponentPropsWithoutRef<'select'>) {
  return <span className={'select-wrap ' + className}><select {...props}>{children}</select><ChevronDown size={14} aria-hidden /></span>
}

const tagClasses: Record<Tag, string> = {
  Дизайн: 'design', Разработка: 'development', Тестирование: 'testing', Маркетинг: 'marketing',
}

export function TagBadge({ tag }: { tag: Tag }) {
  return <span className={'tag ' + tagClasses[tag]}>{tag}</span>
}

export function Busy({ label = 'Загрузка…' }: { label?: string }) {
  return <div className="feedback" role="status"><LoaderCircle className="animate-spin" size={18} />{label}</div>
}

export function ErrorState({ error, retry }: { error: string; retry?: () => void }) {
  return <div className="error-state" role="alert"><CircleAlert size={18} /><span>{error}</span>
    {retry && <button className="button secondary" onClick={retry}>Повторить</button>}
  </div>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><Archive size={24} aria-hidden /><strong>{title}</strong>{children}</div>
}

export function Dialog({ title, children, onClose, wide = false, busy = false, hideTitle = false }: {
  title: string; children: ReactNode; onClose: () => void; wide?: boolean; busy?: boolean; hideTitle?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  return <dialog
    ref={ref} aria-label={title} className={'dialog' + (wide ? ' dialog-wide' : '')}
    onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
    onClick={event => { if (event.target === event.currentTarget && !busy) onClose() }}
  >
    <div className={'dialog-inner' + (hideTitle ? ' flush' : '')}>
      <button type="button" className="icon-button dialog-close" title="Закрыть" aria-label="Закрыть" disabled={busy} onClick={onClose}><X size={20} /></button>
      {!hideTitle && <h2>{title}</h2>}
      {children}
    </div>
  </dialog>
}

export type Confirmation = { title: string; description: string; label: string; danger?: boolean; run: () => Promise<void> }
export function Confirm({ action, onClose }: { action: Confirmation; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    setBusy(true)
    setError('')
    try {
      await action.run()
      onClose()
    } catch (reason) {
      setError(errorMessage(reason))
      setBusy(false)
    }
  }
  return <Dialog title={action.title} onClose={onClose} busy={busy}>
    <p className="muted">{action.description}</p>
    {error && <ErrorState error={error} />}
    <div className="dialog-actions">
      <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Отмена</button>
      <button type="button" className={'button ' + (action.danger ? 'danger' : 'primary')} onClick={() => void submit()} disabled={busy}>{busy ? 'Выполняется…' : action.label}</button>
    </div>
  </Dialog>
}

const Toast = createContext<(text: string, error?: boolean) => void>(() => undefined)

export function Notifications({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const notify = useCallback((text: string, error = false) => {
    clearTimeout(timer.current)
    setToast({ text, error })
    timer.current = setTimeout(() => setToast(null), 4200)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])
  return <Toast.Provider value={notify}>{children}{toast &&
    <div className={'toast' + (toast.error ? ' toast-error' : '')} role={toast.error ? 'alert' : 'status'}>
      {toast.error ? <CircleAlert size={18} /> : <Check size={18} />}{toast.text}
      <button className="icon-button" aria-label="Закрыть уведомление" onClick={() => setToast(null)}><X size={16} /></button>
    </div>
  }</Toast.Provider>
}

export const useNotify = () => useContext(Toast)

export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  const sequence = useRef(0)
  const refresh = useCallback(async () => {
    const current = ++sequence.current
    setState(old => ({ ...old, error: undefined, loading: true }))
    try {
      const data = await load()
      if (current === sequence.current) setState({ data, loading: false })
    } catch (error) {
      if (current === sequence.current) setState(old => ({ ...old, error: errorMessage(error), loading: false }))
    }
  }, [load])
  useEffect(() => {
    void refresh()
    return () => { ++sequence.current }
  }, [refresh])
  const replace = (update: (data: T) => T) => setState(old => old.data === undefined ? old : { ...old, data: update(old.data) })
  return { ...state, refresh, replace }
}

export async function loadPeople() {
  const people = await request<AdminUsers | AvatarUser[]>('/users')
  return Array.isArray(people) ? people : people.users.filter(user => user.isActive)
}

export const dateShort = (value: string) => new Intl.DateTimeFormat('ru', {
  dateStyle: 'short', timeZone: 'UTC',
}).format(new Date(value))

export const dateLong = (value: string) => new Intl.DateTimeFormat('ru', {
  dateStyle: 'long', timeZone: 'UTC',
}).format(new Date(value))

export function localDay(date = new Date()) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return shifted.toISOString().slice(0, 10)
}

export function weekRange(date = new Date()) {
  const start = new Date(date)
  start.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  return [localDay(start), localDay(end)]
}

export function relativeTime(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000))
  if (!minutes) return 'только что'
  const format = new Intl.RelativeTimeFormat('ru', { numeric: 'always', style: 'short' })
  if (minutes < 60) return format.format(-minutes, 'minute')
  if (minutes < 1440) return format.format(-Math.floor(minutes / 60), 'hour')
  if (minutes < 10080) return format.format(-Math.floor(minutes / 1440), 'day')
  return dateShort(value)
}
