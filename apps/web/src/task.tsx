import { Archive, CalendarDays, Pencil, RotateCcw, Send, Trash2 } from 'lucide-react'
import { useCallback, useState, type FormEvent } from 'react'
import { commentSchema, tags, taskCreateSchema, taskUpdateSchema, type AvatarUser, type Column, type Comment, type Task, type TaskDetail, type User } from '@taskflow/shared'
import { errorMessage, request } from './api'
import { Avatar, Busy, Confirm, dateLong, Dialog, ErrorState, Field, relativeTime, Select, TagBadge, useLoad, useNotify, type Confirmation } from './ui'

type OptionData = { columns: Column[]; people: AvatarUser[] }
type TaskDraft = { title: string; description: string; columnId: string; assigneeId: string; dueDate: string; tag: string }

function draftFrom(task?: Task, columnId = ''): TaskDraft {
  return {
    title: task?.title ?? '', description: task?.description ?? '', columnId: task?.columnId ?? columnId,
    assigneeId: task?.assigneeId ?? '', dueDate: task?.dueDate?.slice(0, 10) ?? '', tag: task?.tag ?? '',
  }
}

function payload(draft: TaskDraft) {
  return { ...draft, assigneeId: draft.assigneeId || null, dueDate: draft.dueDate || null, tag: draft.tag || null }
}

function AssigneeSelect({ people, ...props }: { people: AvatarUser[] } & React.ComponentPropsWithoutRef<'select'>) {
  return <Select {...props}><option value="">Без исполнителя</option>
    {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
  </Select>
}

function ColumnSelect({ columns, ...props }: { columns: Column[] } & React.ComponentPropsWithoutRef<'select'>) {
  return <Select {...props}>{columns.map(column => <option key={column.id} value={column.id}>{column.title}</option>)}</Select>
}

function TagSelect(props: React.ComponentPropsWithoutRef<'select'>) {
  return <Select {...props}><option value="">Без тега</option>{tags.map(tag => <option key={tag}>{tag}</option>)}</Select>
}

function TaskFields({ draft, setDraft, columns, people, editing }: OptionData & {
  draft: TaskDraft; setDraft: (draft: TaskDraft) => void; editing?: boolean
}) {
  const change = (field: keyof TaskDraft) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setDraft({ ...draft, [field]: event.target.value })
  return <>
    <Field label="Заголовок"><input autoFocus={!editing} required maxLength={200} placeholder="Что нужно сделать?" value={draft.title} onChange={change('title')} /></Field>
    <Field label="Описание"><textarea rows={4} maxLength={20000} placeholder="Добавьте детали задачи" value={draft.description} onChange={change('description')} /></Field>
    <div className="form-grid">
      <Field label="Колонка"><ColumnSelect columns={columns} value={draft.columnId} onChange={change('columnId')} /></Field>
      <Field label="Исполнитель"><AssigneeSelect people={people} value={draft.assigneeId} onChange={change('assigneeId')} /></Field>
      <Field label="Срок"><input type="date" value={draft.dueDate} onChange={change('dueDate')} /></Field>
      <Field label="Тег"><TagSelect value={draft.tag} onChange={change('tag')} /></Field>
    </div>
  </>
}

export function CreateTask({ columns, people, columnId, onClose, onCreated }: OptionData & {
  columnId: string; onClose: () => void; onCreated: () => void
}) {
  const [draft, setDraft] = useState(() => draftFrom(undefined, columnId))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const notify = useNotify()

  async function submit(event: FormEvent) {
    event.preventDefault()
    const validation = taskCreateSchema.safeParse(payload(draft))
    if (!validation.success) { setError(validation.error.issues[0].message); return }
    setBusy(true)
    setError('')
    try {
      await request('/tasks', { method: 'POST', body: validation.data })
      onCreated()
      onClose()
      notify('Задача создана')
    } catch (reason) { setError(errorMessage(reason)) }
    finally { setBusy(false) }
  }

  return <Dialog title="Новая задача" onClose={onClose} busy={busy}>
    <form className="form-stack" onSubmit={event => void submit(event)}>
      <TaskFields {...{ columns, people, draft, setDraft }} />
      {error && <ErrorState error={error} />}
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Отмена</button>
        <button className="button primary" disabled={busy}>{busy ? 'Создаём…' : 'Создать задачу'}</button>
      </div>
    </form>
  </Dialog>
}

function Description({ value }: { value: string }) {
  if (!value) return <p className="muted">Описание отсутствует</p>
  const blocks: { lines: string[]; list: boolean }[] = []
  for (const line of value.split('\n')) {
    const list = /^\s*[-*]\s+/.test(line)
    const previous = blocks.at(-1)
    if (previous?.list === list) previous.lines.push(line)
    else blocks.push({ list, lines: [line] })
  }
  return <div className="description">{blocks.map((block, index) => block.list
    ? <ul key={index}>{block.lines.map((line, lineIndex) => <li key={lineIndex}>{line.replace(/^\s*[-*]\s+/, '')}</li>)}</ul>
    : <p key={index}>{block.lines.join('\n')}</p>)}</div>
}

export function TaskModal({ id, user, columns, people, onClose, onSync, onCommentCount }: OptionData & {
  id: string; user: User; onClose: () => void; onSync: () => void; onCommentCount?: (delta: number) => void
}) {
  const load = useCallback(() => request<TaskDetail>('/tasks/' + id), [id])
  const task = useLoad(load)
  const notify = useNotify()
  const [draft, setDraft] = useState<TaskDraft | null>(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const data = task.data

  async function update(patch: unknown) {
    setBusy(true)
    setError('')
    try {
      const updated = await request<Task>('/tasks/' + id, { method: 'PATCH', body: patch })
      task.replace(old => ({ ...updated, comments: old.comments }))
      onSync()
      return true
    } catch (reason) {
      setError(errorMessage(reason))
      return false
    } finally { setBusy(false) }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!draft) return
    const validation = taskUpdateSchema.safeParse(payload(draft))
    if (!validation.success) { setError(validation.error.issues[0].message); return }
    if (await update(validation.data)) {
      setDraft(null)
      notify('Изменения сохранены')
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    if (sending) return
    const input = commentSchema.safeParse({ body: text })
    if (!input.success) { setError(input.error.issues[0].message); return }
    const pending: Comment = {
      id: 'pending', taskId: id, body: input.data.body, createdAt: new Date().toISOString(), authorId: user.id, author: user,
    }
    setSending(true)
    setError('')
    setText('')
    task.replace(old => ({ ...old, comments: [...old.comments, pending] }))
    onCommentCount?.(1)
    try {
      const comment = await request<Comment>('/tasks/' + id + '/comments', { method: 'POST', body: input.data })
      task.replace(old => ({ ...old, comments: old.comments.map(item => item.id === pending.id ? comment : item) }))
      if (!onCommentCount) onSync()
    } catch (reason) {
      task.replace(old => ({ ...old, comments: old.comments.filter(item => item.id !== pending.id) }))
      onCommentCount?.(-1)
      setText(input.data.body)
      setError(errorMessage(reason))
    } finally { setSending(false) }
  }

  async function removeComment(commentId: string) {
    try {
      await request('/comments/' + commentId, { method: 'DELETE' })
      task.replace(old => ({ ...old, comments: old.comments.filter(item => item.id !== commentId) }))
      if (onCommentCount) onCommentCount(-1)
      else onSync()
    } catch (reason) { setError(errorMessage(reason)) }
  }

  function archive() {
    setConfirmation({
      title: 'Архивировать задачу?', label: 'Архивировать',
      description: 'Задача будет доступна в архиве. Её можно восстановить на доску.',
      async run() {
        await request('/tasks/' + id + '/archive', { method: 'POST' })
        onSync()
        onClose()
        notify('Задача перемещена в архив')
      },
    })
  }

  async function restore() {
    setBusy(true)
    setError('')
    try {
      await request('/tasks/' + id + '/restore', { method: 'POST' })
      onSync()
      onClose()
      notify('Задача восстановлена')
    } catch (reason) { setError(errorMessage(reason)); setBusy(false) }
  }

  if (!data) return <Dialog title="Карточка задачи" onClose={onClose}>
    {task.error ? <ErrorState error={task.error} retry={() => void task.refresh()} /> : <Busy />}
  </Dialog>

  const selectablePeople = data.assignee && !people.some(person => person.id === data.assigneeId) ? [...people, data.assignee] : people
  return <>
    <Dialog title={draft ? 'Редактирование задачи' : data.title} onClose={onClose} wide={!draft} busy={busy || sending} hideTitle={!draft}>
      {draft ? <form className="form-stack" onSubmit={event => void save(event)}>
        <TaskFields editing columns={columns} people={selectablePeople} {...{ draft, setDraft }} />
        {error && <ErrorState error={error} />}
        <div className="dialog-actions">
          <button type="button" className="button secondary" disabled={busy} onClick={() => { setDraft(null); setError('') }}>Отмена</button>
          <button className="button primary" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </div>
      </form> : <div className="task-detail">
        <section className="task-main">
          <h2>{data.title}</h2>
          <div className="task-labels">
            {data.isArchived ? <span className="tag">{data.column.title}</span>
              : <ColumnSelect className="status-select" aria-label="Статус задачи" columns={columns} value={data.columnId} disabled={busy || sending}
                onChange={event => void update({ columnId: event.target.value })} />}
            {data.tag && <TagBadge tag={data.tag} />}
          </div>
          <div className="detail-section"><h3>Описание</h3><Description value={data.description} /></div>
          <div className="detail-section">
            <h3>Комментарии</h3>
            {!data.comments.length && <p className="muted">Пока нет комментариев</p>}
            <ul className="comment-list">{data.comments.map(comment => <li key={comment.id} className={comment.id === 'pending' ? 'comment pending' : 'comment'}>
              <Avatar user={comment.author} size={33} />
              <div><div className="comment-by"><strong>{comment.author.name}</strong><time dateTime={comment.createdAt}>{relativeTime(comment.createdAt)}</time></div><p>{comment.body}</p></div>
              {(!data.isArchived && comment.id !== 'pending' && (user.role === 'ADMIN' || user.id === comment.authorId)) &&
                <button className="icon-button danger-text" title="Удалить комментарий" aria-label={'Удалить комментарий: ' + comment.body}
                  onClick={() => setConfirmation({ title: 'Удалить комментарий?', description: comment.body, label: 'Удалить', danger: true, run: () => removeComment(comment.id) })}>
                  <Trash2 size={16} />
                </button>}
            </li>)}</ul>
            {!data.isArchived && <form className="comment-form" onSubmit={event => void send(event)}>
              <textarea rows={1} placeholder="Написать комментарий..." aria-label="Написать комментарий" value={text} maxLength={5000} disabled={sending}
                onChange={event => setText(event.target.value)} />
              <button className="button primary" disabled={sending || !text.trim()}><Send size={15} />Отправить</button>
            </form>}
          </div>
          {error && <ErrorState error={error} />}
        </section>
        <aside className="task-aside">
          {data.isArchived ? <>
            <div className="detail-section"><h3>Исполнитель</h3><span className="person"><Avatar user={data.assignee} size={29} />{data.assignee?.name || 'Без исполнителя'}</span></div>
            <div className="detail-section"><h3>Срок</h3><span className="person"><CalendarDays size={16} />{data.dueDate ? dateLong(data.dueDate) : 'Без срока'}</span></div>
            <div className="detail-section"><h3>Дата архивации</h3>{data.archivedAt ? dateLong(data.archivedAt) : '—'}</div>
            <div className="task-actions"><button className="button primary" disabled={busy} onClick={() => void restore()}><RotateCcw size={16} />Восстановить</button></div>
          </> : <>
            <Field label="Исполнитель">
              {data.assignee && <span className="person current-assignee"><Avatar user={data.assignee} size={28} />{data.assignee.name}</span>}
              <AssigneeSelect aria-label="Исполнитель" people={selectablePeople} value={data.assigneeId ?? ''} disabled={busy || sending}
                onChange={event => void update({ assigneeId: event.target.value || null })} />
            </Field>
            <Field label="Срок"><input aria-label="Срок" type="date" value={data.dueDate?.slice(0, 10) ?? ''} disabled={busy || sending}
              onChange={event => void update({ dueDate: event.target.value || null })} /></Field>
            <Field label="Колонка"><ColumnSelect aria-label="Колонка" columns={columns} value={data.columnId} disabled={busy || sending}
              onChange={event => void update({ columnId: event.target.value })} /></Field>
            <div className="task-actions">
              <button className="button dark" disabled={busy || sending} onClick={() => { setError(''); setDraft(draftFrom(data)) }}><Pencil size={15} />Редактировать</button>
              <button className="button secondary" disabled={busy || sending} onClick={archive}><Archive size={16} />Архивировать</button>
            </div>
          </>}
        </aside>
      </div>}
    </Dialog>
    {confirmation && <Confirm action={confirmation} onClose={() => setConfirmation(null)} />}
  </>
}
