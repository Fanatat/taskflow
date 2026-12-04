import { boolean, index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import type { Column, Role, Tag } from '@taskflow/shared'

const time = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').$type<Role>().notNull().default('MEMBER'),
  isActive: boolean('is_active').notNull().default(true),
  avatarColor: text('avatar_color').notNull().default('#4F46E5'),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
})

export const columns = pgTable('columns', {
  id: text('id').primaryKey(),
  slug: text('slug').$type<Column['slug']>().notNull().unique(),
  title: text('title').notNull(),
  position: integer('position').notNull().unique(),
  createdAt: time('created_at').notNull().defaultNow(),
})

export const tasks = pgTable('tasks', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  tag: text('tag').$type<Tag>(),
  position: integer('position').notNull().default(0),
  dueDate: time('due_date'),
  isArchived: boolean('is_archived').notNull().default(false),
  archivedAt: time('archived_at'),
  createdAt: time('created_at').notNull().defaultNow(),
  updatedAt: time('updated_at').notNull().defaultNow(),
  columnId: text('column_id').notNull().references(() => columns.id),
  assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  creatorId: text('creator_id').references(() => users.id, { onDelete: 'set null' }),
}, table => [
  index('tasks_column_order_idx').on(table.columnId, table.isArchived, table.position),
  index('tasks_assignee_idx').on(table.assigneeId),
])

export const comments = pgTable('comments', {
  id: text('id').primaryKey(),
  body: text('body').notNull(),
  createdAt: time('created_at').notNull().defaultNow(),
  taskId: text('task_id').notNull().references(() => tasks.id, { onDelete: 'cascade' }),
  authorId: text('author_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
}, table => [index('comments_task_date_idx').on(table.taskId, table.createdAt)])

export const apiKeys = pgTable('api_keys', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  keyPrefix: text('key_prefix').notNull(),
  keySuffix: text('key_suffix').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  isActive: boolean('is_active').notNull().default(true),
  lastUsedAt: time('last_used_at'),
  createdAt: time('created_at').notNull().defaultNow(),
  createdById: text('created_by_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
})

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  expiresAt: time('expires_at').notNull(),
}, table => [
  index('sessions_user_idx').on(table.userId),
  index('sessions_expiry_idx').on(table.expiresAt),
])

export const migrations = pgTable('taskflow_migrations', {
  version: integer('version').primaryKey(),
})

export const avatarFields = { id: users.id, name: users.name, avatarColor: users.avatarColor }
export const userFields = {
  ...avatarFields, email: users.email, role: users.role, isActive: users.isActive,
  createdAt: users.createdAt, updatedAt: users.updatedAt,
}
export const apiKeyFields = {
  id: apiKeys.id, name: apiKeys.name, keyPrefix: apiKeys.keyPrefix, keySuffix: apiKeys.keySuffix,
  isActive: apiKeys.isActive, lastUsedAt: apiKeys.lastUsedAt, createdAt: apiKeys.createdAt,
}
