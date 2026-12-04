import {
  closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Archive, Bell, CalendarDays, CheckCircle2, Ellipsis, GripVertical, ListFilter, MessageCircle, Plus, RotateCcw, Settings, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { tags, type Column, type Task, type User } from '@taskflow/shared'
import { errorMessage, request } from './api'
import { CreateTask, TaskModal } from './task'
import { Avatar, Busy, Confirm, dateShort, Empty, ErrorState, Field, loadPeople, localDay, SearchBox, Select, TagBadge, useLoad, useNotify, weekRange, type Confirmation } from './ui'

const emptyFilters = { person: '', tag: '', due: '' }
const statusClass: Record<Column['slug'], string> = { todo: 'todo', in_progress: 'progress', review: 'review', done: 'done' }

async function loadBoard() {
  const [columns, tasks, people] = await Promise.all([request<Column[]>('/columns'), request<Task[]>('/tasks'), loadPeople()])
  return { columns, tasks, people }
}

async function loadArchive() {
  const [columns, tasks, people] = await Promise.all([request<Column[]>('/columns'), request<Task[]>('/tasks?archived=true'), loadPeople()])
  return { columns, tasks: tasks.sort((a, b) => (b.archivedAt ?? '').localeCompare(a.archivedAt ?? '')), people }
}

function overdue(task: Task) {
  return task.column.slug !== 'done' && Boolean(task.dueDate && task.dueDate.slice(0, 10) < localDay())
}

function matching(tasks: Task[], search: string, filters: typeof emptyFilters) {
  const searchTerm = search.trim().toLocaleLowerCase('ru')
  const [weekStart, weekEnd] = weekRange()
  return tasks.filter(task => {
    const due = task.dueDate?.slice(0, 10)
    return (!searchTerm || (task.title + '\n' + task.description).toLocaleLowerCase('ru').includes(searchTerm))
      && (!filters.person || task.assigneeId === filters.person)
      && (!filters.tag || task.tag === filters.tag)
      && (filters.due !== 'late' || overdue(task))
      && (filters.due !== 'none' || !due)
      && (filters.due !== 'week' || Boolean(due && due >= weekStart && due <= weekEnd))
  })
}

function CardContent({ task }: { task: Task }) {
  return <>
    <span className="card-title">{task.column.slug === 'done' && <CheckCircle2 size={16} />}{task.title}</span>
    {task.tag && <TagBadge tag={task.tag} />}
    <span className="card-meta">
      <span className={overdue(task) ? 'late' : ''}><CalendarDays size={15} />{task.dueDate ? dateShort(task.dueDate) : 'Без срока'}</span>
      <span title="Комментарии"><MessageCircle size={15} />{task._count.comments}</span>
      <span className="card-avatar"><Avatar user={task.assignee} size={29} /></span>
    </span>
  </>
}

function TaskCard({ task, open, disabled }: { task: Task; open: () => void; disabled: boolean }) {
  const item = useSortable({ id: task.id, data: { kind: 'task', columnId: task.columnId }, disabled })
  return <article ref={item.setNodeRef} className={'task-card' + (item.isDragging ? ' dragging' : '')}
    style={{ transform: CSS.Transform.toString(item.transform), transition: item.transition }}>
    <button className="task-open" onClick={open} onPointerDown={event => item.listeners?.onPointerDown?.(event)} disabled={item.isDragging}>
      <CardContent task={task} />
    </button>
    <button className="icon-button drag-handle" aria-label={'Переместить задачу: ' + task.title} title="Перетащить карточку"
      {...item.attributes} {...item.listeners} ref={item.setActivatorNodeRef} disabled={disabled}>
      <GripVertical size={17} />
    </button>
  </article>
}

function BoardColumn({ column, tasks, open, create, disabled }: {
  column: Column; tasks: Task[]; open: (id: string) => void; create: () => void; disabled: boolean
}) {
  const drop = useDroppable({ id: column.id, data: { kind: 'column', columnId: column.id }, disabled })
  return <section className={'board-column ' + statusClass[column.slug]} aria-label={column.title}>
    <header className="column-heading">
      <span className="column-dot" />
      <h2>{column.title}</h2>
      <span className="column-count" aria-label={'Задач: ' + tasks.length}>{tasks.length}</span>
      <details className="popover-anchor column-menu">
        <summary className="icon-button" title="Действия колонки" aria-label={'Действия: ' + column.title}><Ellipsis size={19} /></summary>
        <div className="popover">
          <button className="button secondary" onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); create() }}><Plus size={16} />Добавить задачу</button>
        </div>
      </details>
    </header>
    <div ref={drop.setNodeRef} className={'column-body' + (drop.isOver ? ' drop-over' : '')}>
      <SortableContext items={tasks.map(task => task.id)} strategy={verticalListSortingStrategy}>
        {tasks.map(task => <TaskCard key={task.id} task={task} open={() => open(task.id)} disabled={disabled} />)}
      </SortableContext>
      {!tasks.length && <div className="column-empty">Нет задач</div>}
      <button className="column-add" onClick={create}><Plus size={17} />Добавить задачу</button>
    </div>
  </section>
}

const collision: CollisionDetection = args => {
  const pointer = pointerWithin(args)
  const pointerCards = pointer.filter(hit => args.droppableContainers.find(container => container.id === hit.id)?.data.current?.kind === 'task')
  if (pointerCards.length) return pointerCards
  if (pointer.length) return pointer
  if (args.pointerCoordinates) return []
  return closestCenter(args)
}

const dndInstructions = {
  draggable: 'Нажмите пробел, чтобы поднять карточку. Перемещайте её стрелками. Нажмите пробел для сохранения или Escape для отмены.',
}

export function Board({ user }: { user: User }) {
  const board = useLoad(loadBoard)
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState(emptyFilters)
  const [selected, setSelected] = useState<string>()
  const [creating, setCreating] = useState<string>()
  const [dragging, setDragging] = useState<string>()
  const [moving, setMoving] = useState(false)
  const movingNow = useRef(false)
  const notify = useNotify()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
  const data = board.data
  const filterCount = Object.values(filters).filter(Boolean).length
  const visible = data ? matching(data.tasks, search, filters) : []
  const late = data?.tasks.filter(overdue) ?? []
  const active = data?.tasks.find(task => task.id === dragging)

  async function finishDrag(event: DragEndEvent) {
    setDragging(undefined)
    if (!data || !event.over || event.active.id === event.over.id || movingNow.current) return
    const original = data.tasks
    const task = original.find(item => item.id === event.active.id)
    const target = data.columns.find(column => column.id === event.over?.data.current?.columnId)
    if (!task || !target) return
    const anchor = original.find(item => item.id === event.over?.id)
    const siblings = original.filter(item => item.columnId === target.id && item.id !== task.id)
    const position = anchor ? Math.min(anchor.position, siblings.length) : siblings.length
    if (target.id === task.columnId && position === task.position) return

    movingNow.current = true
    setMoving(true)
    siblings.splice(position, 0, { ...task, column: target, columnId: target.id })
    const source = task.columnId === target.id ? [] : original.filter(item => item.columnId === task.columnId && item.id !== task.id)
    const next = [
      ...original.filter(item => item.columnId !== task.columnId && item.columnId !== target.id),
      ...siblings.map((item, index) => ({ ...item, position: index })),
      ...source.map((item, index) => ({ ...item, position: index })),
    ]
    board.replace(current => ({ ...current, tasks: next }))
    try {
      await request('/tasks/' + task.id + '/move', { method: 'PATCH', body: { columnId: target.id, position } })
      await board.refresh()
      notify('Порядок задач сохранён')
    } catch (reason) {
      board.replace(current => ({ ...current, tasks: original }))
      notify(errorMessage(reason), true)
    } finally {
      movingNow.current = false
      setMoving(false)
    }
  }

  return <div className="board-page">
    <header className="board-top">
      <SearchBox value={search} onChange={setSearch} label="Поиск задач" />
      <div className="toolbar">
        <details className="popover-anchor filters">
          <summary className={'button secondary' + (filterCount ? ' selected' : '')}><ListFilter size={17} /><span>Фильтры</span>{!!filterCount && <span className="filter-count">{filterCount}</span>}</summary>
          <div className="popover filters-popover">
            <div className="spread"><strong>Фильтры задач</strong><button className="text-button" onClick={() => setFilters(emptyFilters)}>Сбросить</button></div>
            <Field label="Исполнитель"><Select value={filters.person} onChange={event => setFilters({ ...filters, person: event.target.value })}>
              <option value="">Все исполнители</option>{data?.people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
            </Select></Field>
            <Field label="Тег"><Select value={filters.tag} onChange={event => setFilters({ ...filters, tag: event.target.value })}>
              <option value="">Все теги</option>{tags.map(tag => <option key={tag}>{tag}</option>)}
            </Select></Field>
            <Field label="Срок"><Select value={filters.due} onChange={event => setFilters({ ...filters, due: event.target.value })}>
              <option value="">Все сроки</option><option value="late">Просроченные</option><option value="week">На этой неделе</option><option value="none">Без срока</option>
            </Select></Field>
          </div>
        </details>
        <button className="button primary" disabled={!data || moving} onClick={() => setCreating(data?.columns[0]?.id)}><Plus size={18} /><span>Новая задача</span></button>
        <details className="popover-anchor board-notices">
          <summary className="icon-button notices-button" aria-label="Просроченные задачи" title="Просроченные задачи"><Bell size={20} />{late.length > 0 && <span />}</summary>
          <div className="popover notice-popover">
            <strong>Просроченные задачи</strong>
            {late.length ? late.map(task => <button key={task.id} className="notice-item" onClick={event => {
              event.currentTarget.closest('details')?.removeAttribute('open')
              setSelected(task.id)
            }}>{task.title}</button>) : <p className="muted small">Просроченных задач нет.</p>}
          </div>
        </details>
        <Link to="/settings/api" className="icon-button board-settings" aria-label="Открыть настройки API" title="Настройки"><Settings size={20} /></Link>
      </div>
    </header>
    {board.error && <div className="board-feedback"><ErrorState error={board.error} retry={() => void board.refresh()} /></div>}
    {!data && board.loading && <Busy label="Загружаем доску…" />}
    {data && <>
      <div className="board-scroll">
        <DndContext
          sensors={sensors} collisionDetection={collision} accessibility={{ screenReaderInstructions: dndInstructions }}
          onDragStart={event => setDragging(String(event.active.id))} onDragCancel={() => setDragging(undefined)}
          onDragEnd={event => void finishDrag(event)}
        >
          <div className="board-grid" aria-label="Канбан-доска">
            {data.columns.map(column => <BoardColumn key={column.id} column={column}
              tasks={visible.filter(task => task.columnId === column.id).sort((a, b) => a.position - b.position)}
              open={setSelected} create={() => setCreating(column.id)} disabled={moving || board.loading} />)}
          </div>
          <DragOverlay dropAnimation={null}>{active && <div className="task-card drag-overlay"><div className="task-open"><CardContent task={active} /></div></div>}</DragOverlay>
        </DndContext>
      </div>
      {creating && <CreateTask columnId={creating} columns={data.columns} people={data.people} onClose={() => setCreating(undefined)} onCreated={() => void board.refresh()} />}
      {selected && <TaskModal key={selected} id={selected} user={user} columns={data.columns} people={data.people}
        onClose={() => setSelected(undefined)} onSync={() => void board.refresh()}
        onCommentCount={delta => board.replace(current => ({ ...current, tasks: current.tasks.map(task => task.id === selected
          ? { ...task, _count: { comments: Math.max(0, task._count.comments + delta) } } : task) }))} />}
    </>}
  </div>
}

export function ArchiveView({ user }: { user: User }) {
  const archive = useLoad(loadArchive)
  const notify = useNotify()
  const [search, setSearch] = useState('')
  const [column, setColumn] = useState('')
  const [selected, setSelected] = useState<string>()
  const [pending, setPending] = useState<string>()
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const data = archive.data
  const visible = data ? matching(data.tasks, search, emptyFilters).filter(task => !column || task.columnId === column) : []

  async function restore(id: string) {
    setPending(id)
    try {
      await request('/tasks/' + id + '/restore', { method: 'POST' })
      archive.replace(current => ({ ...current, tasks: current.tasks.filter(task => task.id !== id) }))
      notify('Задача восстановлена')
    } catch (reason) { notify(errorMessage(reason), true) }
    finally { setPending(undefined) }
  }

  function remove(task: Task) {
    setConfirmation({
      title: 'Удалить задачу навсегда?', description: 'Задача «' + task.title + '» и её комментарии будут удалены.',
      label: 'Удалить навсегда', danger: true,
      async run() {
        await request('/tasks/' + task.id, { method: 'DELETE' })
        archive.replace(current => ({ ...current, tasks: current.tasks.filter(item => item.id !== task.id) }))
        notify('Задача удалена')
      },
    })
  }
  return <div className="content-page">
    <header className="page-heading">
      <div><h1>Архив</h1><p>Архивированные задачи команды</p></div>
      <div className="toolbar"><SearchBox value={search} onChange={setSearch} label="Поиск в архиве" />
        <Select aria-label="Фильтр по колонке" value={column} onChange={event => setColumn(event.target.value)}>
          <option value="">Все колонки</option>{data?.columns.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </Select>
      </div>
    </header>
    {archive.error && <ErrorState error={archive.error} retry={() => void archive.refresh()} />}
    {!data && archive.loading && <Busy label="Загружаем архив…" />}
    {data && (visible.length ? <div className="table-box"><table className="archive-table">
      <thead><tr><th>Задача</th><th>Колонка</th><th>Исполнитель</th><th>В архиве с</th><th><span className="sr-only">Действия</span></th></tr></thead>
      <tbody>{visible.map(task => <tr key={task.id}>
        <td><button className="table-title" onClick={() => setSelected(task.id)}><Archive size={16} />{task.title}</button>{task.tag && <TagBadge tag={task.tag} />}</td>
        <td><span className={'state-badge ' + statusClass[task.column.slug]}>{task.column.title}</span></td>
        <td><span className="person"><Avatar user={task.assignee} size={27} />{task.assignee?.name || '—'}</span></td>
        <td className="muted">{task.archivedAt ? dateShort(task.archivedAt) : '—'}</td>
        <td><div className="row-actions">
          <button className="button secondary" disabled={Boolean(pending)} onClick={() => void restore(task.id)}><RotateCcw size={15} />Восстановить</button>
          {user.role === 'ADMIN' && <button className="icon-button danger-text" aria-label={'Удалить навсегда: ' + task.title} title="Удалить навсегда" onClick={() => remove(task)}><Trash2 size={17} /></button>}
        </div></td>
      </tr>)}</tbody>
    </table></div> : <Empty title={data.tasks.length ? 'Задачи не найдены' : 'Архив пуст'} />)}
    {data && selected && <TaskModal key={selected} id={selected} user={user} columns={data.columns} people={data.people} onClose={() => setSelected(undefined)} onSync={() => void archive.refresh()} />}
    {confirmation && <Confirm action={confirmation} onClose={() => setConfirmation(null)} />}
  </div>
}
