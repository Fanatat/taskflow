import { z } from 'zod'

export const roles = ['ADMIN', 'MEMBER'] as const
export const tags = ['Дизайн', 'Разработка', 'Тестирование', 'Маркетинг'] as const
export const columnSlugs = ['todo', 'in_progress', 'review', 'done'] as const

export type Role = typeof roles[number]
export type Tag = typeof tags[number]

export const demoAccounts = [
  { id: 'u1', name: 'Александр Волков', email: 'admin@taskflow.ru', password: 'Admin123!', role: 'ADMIN', avatarColor: '#4F46E5' },
  { id: 'u2', name: 'Мария Козлова', email: 'maria@taskflow.ru', password: 'Member123!', role: 'MEMBER', avatarColor: '#DB2777' },
  { id: 'u3', name: 'Алексей Смирнов', email: 'alexey@taskflow.ru', password: 'Member123!', role: 'MEMBER', avatarColor: '#0369A1' },
  { id: 'u4', name: 'Дмитрий Орлов', email: 'dmitry@taskflow.ru', password: 'Member123!', role: 'MEMBER', avatarColor: '#047857' },
] as const

const required = (max: number, message: string) => z.string().trim().min(1, message).max(max)
const id = z.string().trim().min(1).max(100)
const email = z.email('Укажите корректный email').max(254).trim().toLowerCase()
const password = z.string().min(8, 'Минимум 8 символов').refine(
  value => new TextEncoder().encode(value).length <= 72,
  'Пароль слишком длинный',
)
const date = z.union([z.iso.date(), z.iso.datetime({ offset: true })])

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1).max(254),
  password: z.string().min(1).max(256),
  rememberMe: z.boolean().optional(),
})

const taskFields = z.object({
  title: required(200, 'Укажите заголовок'),
  description: z.string().max(20000).optional(),
  assigneeId: id.nullable().optional(),
  dueDate: date.nullable().optional(),
  tag: z.enum(tags).nullable().optional(),
  columnId: id.optional(),
})

export const taskCreateSchema = taskFields.extend({ columnSlug: z.enum(columnSlugs).optional() }).strict().refine(
  value => !(value.columnId && value.columnSlug),
  { path: ['columnId'], message: 'Укажите один идентификатор колонки' },
)
export const taskUpdateSchema = taskFields.partial().strict()
export const moveSchema = z.object({ columnId: id, position: z.number().int().min(0).max(2147483647) }).strict()
export const commentSchema = z.object({ body: required(5000, 'Введите комментарий') }).strict()
export const taskQuerySchema = z.object({
  archived: z.enum(['false', 'true', 'all']).default('false'),
  status: z.enum(columnSlugs).optional(),
  columnId: id.optional(),
  columnSlug: z.enum(columnSlugs).optional(),
  assigneeId: id.optional(),
  tag: z.enum(tags).optional(),
  search: z.string().trim().max(200).optional(),
})

export const userCreateSchema = z.object({
  name: required(100, 'Укажите имя'),
  email: z.string().trim().pipe(email),
  password,
  role: z.enum(roles).default('MEMBER'),
}).strict()

export const userUpdateSchema = userCreateSchema.extend({ role: z.enum(roles) }).partial().extend({
  isActive: z.boolean().optional(),
}).strict()

export const keyCreateSchema = z.object({ name: required(100, 'Укажите название ключа') }).strict()

export interface AvatarUser {
  id: string
  name: string
  avatarColor: string
}

export interface User extends AvatarUser {
  email: string
  role: Role
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface Column {
  id: string
  slug: typeof columnSlugs[number]
  title: string
  position: number
  createdAt: string
}

export interface Comment {
  id: string
  body: string
  createdAt: string
  taskId: string
  authorId: string
  author: AvatarUser
}

export interface Task {
  id: string
  title: string
  description: string
  tag: Tag | null
  position: number
  dueDate: string | null
  isArchived: boolean
  archivedAt: string | null
  createdAt: string
  updatedAt: string
  columnId: string
  assigneeId: string | null
  creatorId: string | null
  assignee: AvatarUser | null
  column: Column
  _count: { comments: number }
}

export type TaskDetail = Task & { comments: Comment[] }
export type TaskForm = z.input<typeof taskCreateSchema>
export type UserForm = z.input<typeof userCreateSchema>
export type UserPatch = z.input<typeof userUpdateSchema>

export interface ApiKey {
  id: string
  name: string
  keyPrefix: string
  keySuffix: string
  isActive: boolean
  lastUsedAt: string | null
  createdAt: string
}

export interface AdminUsers {
  users: User[]
  metrics: { totalUsers: number; adminCount: number; activeApiKeys: number }
}
