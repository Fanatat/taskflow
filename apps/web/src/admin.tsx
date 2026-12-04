import { CodeXml, Copy, KeyRound, Pencil, Plus, Shield, Trash2, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { roles, userCreateSchema, userUpdateSchema, keyCreateSchema, type AdminUsers, type ApiKey, type Role, type User, type UserPatch } from '@taskflow/shared'
import { apiBase, errorMessage, request } from './api'
import { Avatar, Busy, Confirm, dateShort, Dialog, Empty, ErrorState, Field, roleClass, roleNames, SearchBox, Select, useLoad, useNotify, type Confirmation } from './ui'

const loadUsers = () => request<AdminUsers>('/users')
const loadKeys = () => request<ApiKey[]>('/api-keys')

function RoleSelect(props: React.ComponentPropsWithoutRef<'select'>) {
  return <Select {...props} className={'role-select ' + roleClass(props.value as Role)}>
    {roles.map(role => <option value={role} key={role}>{roleNames[role]}</option>)}
  </Select>
}

function UserEditor({ target, onClose, onSaved }: { target?: User; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState({
    name: target?.name ?? '', email: target?.email ?? '', password: '', role: target?.role ?? 'MEMBER' as Role,
    isActive: target?.isActive ?? true,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const notify = useNotify()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const { password, isActive, ...details } = values
    const input = target
      ? userUpdateSchema.safeParse({ ...details, password: password || undefined, isActive })
      : userCreateSchema.safeParse({ ...details, password })
    if (!input.success) { setError(input.error.issues[0].message); return }
    setBusy(true)
    setError('')
    try {
      await request(target ? '/users/' + target.id : '/users', { method: target ? 'PATCH' : 'POST', body: input.data })
      onSaved()
      onClose()
      notify(target ? 'Пользователь обновлён' : 'Пользователь добавлен')
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <Dialog title={target ? 'Редактировать пользователя' : 'Добавить пользователя'} busy={busy} onClose={onClose}>
    <form className="form-stack" onSubmit={event => void submit(event)}>
      <Field label="Имя"><input autoFocus required maxLength={100} value={values.name} onChange={event => setValues({ ...values, name: event.target.value })} /></Field>
      <Field label="Email"><input type="email" required maxLength={254} value={values.email} onChange={event => setValues({ ...values, email: event.target.value })} /></Field>
      <Field label={target ? 'Новый пароль' : 'Временный пароль'}><input type="password" autoComplete="new-password" required={!target} minLength={8} maxLength={72}
        placeholder={target ? 'Оставьте пустым, чтобы сохранить пароль' : 'Минимум 8 символов'}
        value={values.password} onChange={event => setValues({ ...values, password: event.target.value })} /></Field>
      <Field label="Роль"><Select value={values.role} onChange={event => setValues({ ...values, role: event.target.value as Role })}>
        {roles.map(role => <option value={role} key={role}>{roleNames[role]}</option>)}
      </Select></Field>
      {target && <label className="check-label"><input type="checkbox" checked={values.isActive}
        onChange={event => setValues({ ...values, isActive: event.target.checked })} />Активная учётная запись</label>}
      {error && <ErrorState error={error} />}
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Отмена</button>
        <button className="button primary" disabled={busy}>{busy ? 'Сохраняем…' : target ? 'Сохранить' : 'Добавить'}</button>
      </div>
    </form>
  </Dialog>
}

export function AdminUsersView({ user }: { user: User }) {
  const directory = useLoad(loadUsers)
  const notify = useNotify()
  const [search, setSearch] = useState('')
  const [editor, setEditor] = useState<{ target?: User } | null>(null)
  const [pending, setPending] = useState<string>()
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const { data } = directory
  const term = search.trim().toLocaleLowerCase('ru')
  const visible = data?.users.filter(item => (item.name + ' ' + item.email).toLocaleLowerCase('ru').includes(term)) ?? []

  async function update(target: User, patch: UserPatch) {
    setPending(target.id)
    try {
      await request('/users/' + target.id, { method: 'PATCH', body: patch })
      await directory.refresh()
      notify('Пользователь обновлён')
    } catch (reason) { notify(errorMessage(reason), true) }
    finally { setPending(undefined) }
  }

  function remove(target: User) {
    setConfirmation({
      title: 'Удалить пользователя?', description: 'Будет удалена учётная запись «' + target.name + '».',
      label: 'Удалить', danger: true,
      async run() {
        await request('/users/' + target.id, { method: 'DELETE' })
        await directory.refresh()
        notify('Пользователь удалён')
      },
    })
  }

  return <div className="content-page">
    <header className="page-heading">
      <div><h1>Управление пользователями</h1></div>
      <div className="toolbar"><SearchBox value={search} onChange={setSearch} label="Поиск пользователей" placeholder="Поиск" />
        <button className="button primary" onClick={() => setEditor({})}><Plus size={18} />Добавить пользователя</button>
      </div>
    </header>
    {directory.error && <ErrorState error={directory.error} retry={() => void directory.refresh()} />}
    {!data && directory.loading && <Busy label="Загружаем пользователей…" />}
    {data && <>
      <div className="metrics">
        {[
          { label: 'Всего пользователей', value: data.metrics.totalUsers, icon: Users },
          { label: 'Администраторы', value: data.metrics.adminCount, icon: Shield },
          { label: 'Активные API ключи', value: data.metrics.activeApiKeys, icon: KeyRound },
        ].map(({ label, value, icon: Icon }) => <div className="metric" key={label}>
          <div className="metric-label"><span>{label}</span><Icon size={18} aria-hidden /></div><strong>{value}</strong>
        </div>)}
      </div>
      {visible.length ? <div className="table-box"><table className="users-table">
        <thead><tr><th>Пользователь</th><th>Роль</th><th>Статус</th><th><span className="sr-only">Действия</span></th></tr></thead>
        <tbody>{visible.map(target => <tr key={target.id}>
          <td><div className="person"><Avatar user={target} size={38} /><div className="person-text"><strong>{target.name}</strong><span>{target.email}</span></div></div></td>
          <td><RoleSelect aria-label={'Роль: ' + target.name} value={target.role} disabled={pending === target.id}
            onChange={event => void update(target, { role: event.target.value as Role })} /></td>
          <td><button className="status-toggle" type="button" aria-label={'Активная учётная запись: ' + target.name}
            aria-pressed={target.isActive} disabled={pending === target.id || user.id === target.id}
            title={target.isActive ? 'Отключить пользователя' : 'Активировать пользователя'}
            onClick={() => void update(target, { isActive: !target.isActive })}>
            <span className={'status-dot' + (target.isActive ? ' on' : '')} />{target.isActive ? 'Активен' : 'Отключён'}
          </button></td>
          <td><div className="row-actions">
            <button className="icon-button" disabled={pending === target.id} aria-label={'Редактировать: ' + target.name} title="Редактировать" onClick={() => setEditor({ target })}><Pencil size={17} /></button>
            <button className="icon-button danger-text" disabled={pending === target.id || user.id === target.id}
              aria-label={'Удалить: ' + target.name} title="Удалить" onClick={() => remove(target)}><Trash2 size={17} /></button>
          </div></td>
        </tr>)}</tbody>
      </table></div> : <Empty title="Пользователи не найдены" />}
    </>}
    {editor && <UserEditor target={editor.target} onClose={() => setEditor(null)} onSaved={() => void directory.refresh()} />}
    {confirmation && <Confirm action={confirmation} onClose={() => setConfirmation(null)} />}
  </div>
}

async function copyText(value: string) {
  if (navigator.clipboard) {
    try { await navigator.clipboard.writeText(value); return } catch { /* use selection fallback */ }
  }
  const element = document.createElement('textarea')
  element.value = value
  element.setAttribute('readonly', '')
  element.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
  const parent = document.querySelector('dialog[open]') ?? document.body
  const previous = document.activeElement
  parent.append(element)
  element.select()
  try {
    if (!document.execCommand('copy')) throw new Error('Не удалось скопировать. Выделите текст вручную.')
  } finally {
    element.remove()
    if (previous instanceof HTMLElement) previous.focus()
  }
}

function CopyButton({ value, label = 'Копировать' }: { value: string; label?: string }) {
  const notify = useNotify()
  async function copy() {
    try { await copyText(value); notify('Скопировано') }
    catch (reason) { notify(errorMessage(reason), true) }
  }
  return <button type="button" className="button secondary" onClick={() => void copy()}><Copy size={15} />{label}</button>
}

function KeyEditor({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState('')
  const [plainKey, setPlainKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    const input = keyCreateSchema.safeParse({ name })
    if (!input.success) { setError(input.error.issues[0].message); return }
    setBusy(true)
    setError('')
    try {
      const created = await request<ApiKey & { plainKey: string }>('/api-keys', { method: 'POST', body: input.data })
      setPlainKey(created.plainKey)
      onSaved()
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }
  return <Dialog title={plainKey ? 'API-ключ создан' : 'Создать API-ключ'} busy={busy} onClose={onClose}>
    {plainKey ? <div className="form-stack">
      <p className="muted">Скопируйте ключ. Он показывается один раз.</p>
      <Field label="API-ключ"><input className="key-value" value={plainKey} readOnly onFocus={event => event.currentTarget.select()} /></Field>
      <div className="dialog-actions"><CopyButton value={plainKey} label="Копировать ключ" /><button className="button primary" onClick={onClose}>Готово</button></div>
    </div> : <form className="form-stack" onSubmit={event => void submit(event)}>
      <Field label="Название"><input autoFocus required maxLength={100} placeholder="Например, CI/CD Bot" value={name} onChange={event => setName(event.target.value)} /></Field>
      {error && <ErrorState error={error} />}
      <div className="dialog-actions"><button type="button" className="button secondary" onClick={onClose} disabled={busy}>Отмена</button>
        <button className="button primary" disabled={busy}>{busy ? 'Создаём…' : 'Создать ключ'}</button></div>
    </form>}
  </Dialog>
}

function KeyManager() {
  const keys = useLoad(loadKeys)
  const [creating, setCreating] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const notify = useNotify()
  function revoke(key: ApiKey) {
    setConfirmation({
      title: 'Отозвать API-ключ?', description: 'Интеграции с ключом «' + key.name + '» потеряют доступ.',
      label: 'Отозвать ключ', danger: true,
      async run() {
        await request('/api-keys/' + key.id, { method: 'DELETE' })
        await keys.refresh()
        notify('Ключ отозван')
      },
    })
  }
  return <section className="settings-card">
    <div className="settings-heading"><div><h2><KeyRound size={20} />API-ключи</h2><p>Доступ приложений и скриптов к TaskFlow.</p></div>
      <button className="button primary" onClick={() => setCreating(true)}><Plus size={17} />Создать ключ</button></div>
    {keys.error && <ErrorState error={keys.error} retry={() => void keys.refresh()} />}
    {!keys.data && keys.loading && <Busy />}
    {keys.data && (keys.data.length ? <div className="table-box"><table className="keys-table">
      <thead><tr><th>Название</th><th>Статус</th><th>Создан</th><th>Использован</th><th><span className="sr-only">Действия</span></th></tr></thead>
      <tbody>{keys.data.map(key => <tr key={key.id}>
        <td><div className="person-text"><strong>{key.name}</strong><code>{key.keyPrefix}…{key.keySuffix}</code></div></td>
        <td><span className="person"><span className={'status-dot' + (key.isActive ? ' on' : '')} />{key.isActive ? 'Активен' : 'Отозван'}</span></td>
        <td>{dateShort(key.createdAt)}</td><td>{key.lastUsedAt ? dateShort(key.lastUsedAt) : '—'}</td>
        <td>{key.isActive && <button className="button secondary danger-text" onClick={() => revoke(key)}>Отозвать</button>}</td>
      </tr>)}</tbody>
    </table></div> : <Empty title="API-ключей пока нет" />)}
    {creating && <KeyEditor onClose={() => setCreating(false)} onSaved={() => void keys.refresh()} />}
    {confirmation && <Confirm action={confirmation} onClose={() => setConfirmation(null)} />}
  </section>
}

const examples = [
  { title: 'Список задач', path: '/tasks?columnSlug=in_progress&archived=false', method: 'GET' },
  { title: 'Создать задачу', path: '/tasks', method: 'POST', body: { title: 'Проверить интеграцию', columnSlug: 'todo' } },
  { title: 'Переместить задачу', path: '/tasks/<id>/move', method: 'PATCH', body: { columnId: 'col_review', position: 0 } },
  { title: 'Добавить комментарий', path: '/tasks/<id>/comments', method: 'POST', body: { body: 'Проверено через API' } },
  { title: 'Архивировать задачу', path: '/tasks/<id>/archive', method: 'POST' },
]

export function ApiSettings({ user }: { user: User }) {
  const [selected, setSelected] = useState(0)
  const sample = examples[selected]
  const curl = [
    "curl -X " + sample.method + " '" + apiBase + '/api' + sample.path + "'",
    "  -H 'Authorization: Bearer <token>'",
    ...(sample.body ? ["  -H 'Content-Type: application/json'", "  -d '" + JSON.stringify(sample.body) + "'"] : []),
  ].join(' \\\n')
  return <div className="content-page settings-page">
    <header className="page-heading"><div><h1>API и настройки</h1><p>HTTP API для интеграций с доской задач</p></div></header>
    {user.role === 'ADMIN' && <KeyManager />}
    <section className="settings-card">
      <div className="settings-heading"><div><h2><CodeXml size={21} />Документация HTTP API</h2>
        <p>Передавайте JWT или API-ключ в заголовке <code>Authorization: Bearer &lt;token&gt;</code>.</p></div></div>
      <div className="api-example">
        <div className="spread api-example-bar">
          <Select aria-label="Пример запроса" value={selected} onChange={event => setSelected(Number(event.target.value))}>
            {examples.map((example, index) => <option key={index} value={index}>{example.title}</option>)}
          </Select>
          <CopyButton value={curl} />
        </div>
        <pre><code>{curl}</code></pre>
      </div>
      <a className="text-button docs-link" href="https://github.com/Fanatat/taskflow/blob/main/README.md#http-api" target="_blank" rel="noreferrer">Все методы HTTP API</a>
    </section>
  </div>
}
