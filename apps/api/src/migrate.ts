import { hash } from 'bcryptjs'
import { sql } from 'drizzle-orm'
import { demoAccounts } from '@taskflow/shared'
import type { Db, Transaction } from './db'
import { apiKeys, columns, comments, migrations, tasks, users } from './schema'
import { hashKey, keyMetadata, newKey } from './security'

const initialSchema = [
  "CREATE TABLE users (id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, password_hash text NOT NULL, role text NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('ADMIN', 'MEMBER')), is_active boolean NOT NULL DEFAULT true, avatar_color text NOT NULL DEFAULT '#4F46E5', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())",
  "CREATE TABLE columns (id text PRIMARY KEY, slug text NOT NULL UNIQUE, title text NOT NULL, position integer NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now())",
  "CREATE TABLE tasks (id text PRIMARY KEY, title text NOT NULL, description text NOT NULL DEFAULT '', tag text, position integer NOT NULL DEFAULT 0 CHECK (position >= 0), due_date timestamptz, is_archived boolean NOT NULL DEFAULT false, archived_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), column_id text NOT NULL REFERENCES columns(id), assignee_id text REFERENCES users(id) ON DELETE SET NULL, creator_id text REFERENCES users(id) ON DELETE SET NULL, CHECK (is_archived = (archived_at IS NOT NULL)))",
  "CREATE INDEX tasks_column_order_idx ON tasks(column_id, is_archived, position)",
  "CREATE INDEX tasks_assignee_idx ON tasks(assignee_id)",
  "CREATE TABLE comments (id text PRIMARY KEY, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), task_id text NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, author_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE)",
  "CREATE INDEX comments_task_date_idx ON comments(task_id, created_at)",
  "CREATE TABLE api_keys (id text PRIMARY KEY, name text NOT NULL, key_prefix text NOT NULL, key_suffix text NOT NULL, key_hash text NOT NULL UNIQUE, is_active boolean NOT NULL DEFAULT true, last_used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), created_by_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE)",
  "CREATE TABLE sessions (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL)",
  "CREATE INDEX sessions_user_idx ON sessions(user_id)",
  "CREATE INDEX sessions_expiry_idx ON sessions(expires_at)",
]

async function seed(db: Transaction) {
  const members = await Promise.all(demoAccounts.map(async ({ password, ...user }) => ({
    ...user, passwordHash: await hash(password, 10),
  })))
  await db.insert(users).values(members)
  await db.insert(columns).values([
    { id: 'col_todo', slug: 'todo', title: 'К выполнению', position: 0 },
    { id: 'col_in_progress', slug: 'in_progress', title: 'В работе', position: 1 },
    { id: 'col_review', slug: 'review', title: 'На проверке', position: 2 },
    { id: 'col_done', slug: 'done', title: 'Готово', position: 3 },
  ])

  const day = (offset: number) => {
    const date = new Date()
    date.setUTCHours(0, 0, 0, 0)
    date.setUTCDate(date.getUTCDate() + offset)
    return date
  }
  const cards: (typeof tasks.$inferInsert)[] = [
    { id: 't1', title: 'Редизайн дашборда', tag: 'Дизайн', columnId: 'col_todo', position: 0, assigneeId: 'u2', dueDate: day(7), description: '- Обновить сетку KPI-карточек\n- Проверить контрастность\n- Подготовить адаптив под планшеты' },
    { id: 't2', title: 'Исправление багов авторизации', tag: 'Разработка', columnId: 'col_todo', position: 1, assigneeId: 'u3', dueDate: day(3), description: 'Проверить истечение сессии и обработку отключённых аккаунтов.' },
    { id: 't3', title: 'Запуск промо-страницы релиза', tag: 'Маркетинг', columnId: 'col_todo', position: 2, assigneeId: 'u4', dueDate: day(-2), description: 'Собрать финальные тексты и скриншоты, проверить UTM-метки.' },
    { id: 't4', title: 'Настроить HTTP API для задач', tag: 'Разработка', columnId: 'col_in_progress', position: 0, assigneeId: 'u3', dueDate: day(8), description: '- Реализовать endpoints для CRUD\n- Добавить валидацию запросов\n- Покрыть тестами' },
    { id: 't5', title: 'Оптимизация drag-and-drop на доске', tag: 'Разработка', columnId: 'col_in_progress', position: 1, assigneeId: 'u1', dueDate: day(10), description: 'Добавить плавный пересчёт позиций и проверить мобильные экраны.' },
    { id: 't6', title: 'Создание контент-плана', tag: 'Тестирование', columnId: 'col_review', position: 0, assigneeId: 'u4', dueDate: day(2), description: 'Согласовать календарь публикаций и сценарии онбординга новых команд.' },
    { id: 't7', title: 'Подготовка релиза v1.0', tag: 'Дизайн', columnId: 'col_done', position: 0, assigneeId: 'u2', dueDate: day(-6), description: 'Проверить миграции и собрать список изменений.' },
    { id: 't8', title: 'Публикация страницы продукта', tag: 'Маркетинг', columnId: 'col_done', position: 1, assigneeId: 'u3', description: 'Опубликовать страницу и проверить метрики.' },
    { id: 't9', title: 'Собрать референсы для доски', tag: 'Дизайн', columnId: 'col_done', position: 2, assigneeId: 'u2', isArchived: true, archivedAt: day(-3), description: 'Подготовить визуальные референсы и согласовать палитру.' },
  ]
  await db.insert(tasks).values(cards.map(task => ({ creatorId: 'u1', ...task })))

  await db.insert(comments).values([
    { id: 'c1', taskId: 't1', authorId: 'u1', body: 'Макеты в Figma согласованы, можно брать в работу.' },
    { id: 'c2', taskId: 't2', authorId: 'u3', body: 'Ошибка воспроизводится при истёкшем токене, готовлю исправление.' },
    { id: 'c3', taskId: 't3', authorId: 'u2', body: 'Баннеры уже готовы, осталось согласовать текст.' },
    { id: 'c4', taskId: 't4', authorId: 'u3', body: 'Нам нужно будет обновить документацию после этого?', createdAt: new Date(Date.now() - 7_200_000) },
    { id: 'c5', taskId: 't4', authorId: 'u2', body: 'Да, я займусь этим, как только API будет готов', createdAt: new Date(Date.now() - 600_000) },
    { id: 'c6', taskId: 't6', authorId: 'u1', body: 'Отлично структурировано, жду финальной вычитки.' },
  ])
  const key = newKey()
  await db.insert(apiKeys).values({
    id: 'demo-key', name: 'Демо-интеграция', createdById: 'u1', keyHash: hashKey(key), ...keyMetadata(key),
  })
}

export async function initialize(db: Db) {
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(547201, 0)`)
    await tx.execute(sql.raw('CREATE TABLE IF NOT EXISTS taskflow_migrations (version integer PRIMARY KEY)'))
    const applied = await tx.select().from(migrations)
    if (applied.some(migration => migration.version === 1)) return

    for (const statement of initialSchema) await tx.execute(sql.raw(statement))
    await seed(tx)
    await tx.insert(migrations).values({ version: 1 })
  })
}
