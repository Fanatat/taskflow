# Схема базы данных и спецификация HTTP REST API — TaskFlow

## 1. Схема базы данных (Prisma Schema)

Схема рассчитана на SQLite для быстрого локального запуска и совместима с PostgreSQL (достаточно сменить `provider` на `"postgresql"`).

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}

model User {
  id           String    @id @default(cuid())
  name         String
  email        String    @unique
  passwordHash String
  role         String    @default("MEMBER") // "ADMIN" | "MEMBER"
  isActive     Boolean   @default(true)
  avatarColor  String    @default("#4F46E5")
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  assignedTasks Task[]    @relation("TaskAssignee")
  createdTasks  Task[]    @relation("TaskCreator")
  comments      Comment[]
  apiKeys       ApiKey[]
}

model Column {
  id        String   @id @default(cuid())
  slug      String   @unique // "todo" | "in_progress" | "review" | "done"
  title     String   // "К выполнению" | "В работе" | "На проверке" | "Готово"
  position  Int
  createdAt DateTime @default(now())

  tasks     Task[]
}

model Task {
  id          String    @id @default(cuid())
  title       String
  description String    @default("")
  tag         String?   // "Дизайн" | "Разработка" | "Тестирование" | "Маркетинг" и др.
  position    Int       @default(0)
  dueDate     DateTime?
  isArchived  Boolean   @default(false)
  archivedAt  DateTime?
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  columnId    String
  column      Column    @relation(fields: [columnId], references: [id])

  assigneeId  String?
  assignee    User?     @relation("TaskAssignee", fields: [assigneeId], references: [id], onDelete: SetNull)

  creatorId   String?
  creator     User?     @relation("TaskCreator", fields: [creatorId], references: [id], onDelete: SetNull)

  comments    Comment[]

  @@index([columnId, isArchived, position])
  @@index([assigneeId])
}

model Comment {
  id        String   @id @default(cuid())
  body      String
  createdAt DateTime @default(now())

  taskId    String
  task      Task     @relation(fields: [taskId], references: [id], onDelete: Cascade)

  authorId  String
  author    User     @relation(fields: [authorId], references: [id], onDelete: Cascade)

  @@index([taskId, createdAt])
}

model ApiKey {
  id         String    @id @default(cuid())
  name       String
  keyPrefix  String    // первые символы для отображения, напр. "tf_live_9a2f"
  keyHash    String    @unique // SHA-256 хеш полного ключа
  isActive   Boolean   @default(true)
  lastUsedAt DateTime?
  createdAt  DateTime  @default(now())

  createdById String
  createdBy   User     @relation(fields: [createdById], references: [id], onDelete: Cascade)
}
```

---

## 2. Общие соглашения HTTP API

- **Базовый префикс:** `/api`
- **Формат:** `Content-Type: application/json`
- **Авторизация:**
  - Сессионная cookie `taskflow_session` (для браузера), ИЛИ
  - Заголовок `Authorization: Bearer <api_key>` (для внешнего HTTP API).
- **Формат ошибок:**
```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Некорректные данные запроса",
    "details": {
      "title": ["Заголовок обязателен"]
    }
  }
}
```
- **HTTP-статусы:** `200 OK`, `201 Created`, `204 No Content`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict`.

---

## 3. Эндпоинты API

### 3.1. Аутентификация (`/api/auth`)

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| `POST` | `/api/auth/login` | Public | Вход по `{ email, password, rememberMe? }`. Устанавливает `HttpOnly` cookie и возвращает объект пользователя (без `passwordHash`). |
| `POST` | `/api/auth/logout` | Auth | Очищает сессионную cookie. |
| `GET` | `/api/auth/me` | Auth | Возвращает текущего авторизованного пользователя. |

### 3.2. Колонки (`/api/columns`)

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| `GET` | `/api/columns` | Auth / API Key | Возвращает список колонок, отсортированных по `position`. |

### 3.3. Задачи (`/api/tasks`)

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| `GET` | `/api/tasks` | Auth / API Key | Список задач. Query-параметры: `archived` (`false` по умолчанию, `true`, `all`), `columnId`, `columnSlug`, `assigneeId`, `tag`, `search`. Возвращает задачи с `assignee`, `column` и `_count.comments`. |
| `POST` | `/api/tasks` | Auth / API Key | Создание задачи. Поля: `{ title, description?, columnId?, columnSlug?, assigneeId?, dueDate?, tag? }`. Позиция назначается в конец колонки. |
| `GET` | `/api/tasks/:id` | Auth / API Key | Полная карточка задачи, включая `assignee`, `column` и массив `comments` (с `author`, отсортированных по `createdAt asc`). |
| `PATCH` | `/api/tasks/:id` | Auth / API Key | Редактирование полей задачи: `{ title?, description?, assigneeId?, dueDate?, tag?, columnId? }`. |
| `PATCH` | `/api/tasks/:id/move` | Auth / API Key | Перемещение задачи между колонками и/или смена порядка: `{ columnId, position }`. Транзакционно пересчитывает `position` карточек в целевой и исходной колонках. |
| `POST` | `/api/tasks/:id/archive` | Auth / API Key | Архивирование задачи (`isArchived = true`, `archivedAt = now()`). |
| `POST` | `/api/tasks/:id/restore` | Auth / API Key | Восстановление задачи из архива (`isArchived = false`, `archivedAt = null`). |
| `DELETE` | `/api/tasks/:id` | `ADMIN` | Окончательное удаление задачи (рекомендуется для архивных задач). |

#### Пример создания задачи (`POST /api/tasks`)
```json
{
  "title": "Настроить HTTP API для задач",
  "description": "- Реализовать endpoints для CRUD\n- Добавить валидацию запросов\n- Покрыть тестами",
  "columnSlug": "in_progress",
  "tag": "Разработка",
  "assigneeId": "cm4abc123...",
  "dueDate": "2026-12-12T00:00:00.000Z"
}
```

### 3.4. Комментарии (`/api/tasks/:id/comments`, `/api/comments/:id`)

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| `GET` | `/api/tasks/:id/comments` | Auth / API Key | Список комментариев задачи с данными автора. |
| `POST` | `/api/tasks/:id/comments` | Auth / API Key | Добавление комментария `{ body }`. |
| `DELETE` | `/api/comments/:id` | Автор или `ADMIN` | Удаление комментария. |

### 3.5. Пользователи и роли (`/api/users`) — Админка

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| `GET` | `/api/users` | Auth (базовый список для выбора исполнителя) / `ADMIN` (полный список + метрики) | Для `ADMIN` возвращает `{ users, metrics: { totalUsers, adminCount, activeApiKeys } }`. Для `MEMBER` — только активных пользователей (`id, name, avatarColor`) для выпадающего списка «Исполнитель». |
| `POST` | `/api/users` | `ADMIN` | Создание пользователя `{ name, email, password, role }`. При дублировании email — `409 Conflict`. |
| `PATCH` | `/api/users/:id` | `ADMIN` | Изменение `{ name?, email?, role?, isActive?, password? }`. Запрещено понижать роль или отключать последнего активного администратора. |
| `DELETE` | `/api/users/:id` | `ADMIN` | Удаление пользователя (нельзя удалить себя или последнего активного админа). |

### 3.6. API-ключи (`/api/api-keys`)

| Метод | Путь | Доступ | Описание |
|---|---|---|---|
| `GET` | `/api/api-keys` | `ADMIN` | Список ключей (`id, name, keyPrefix, isActive, lastUsedAt, createdAt`) без хешей. |
| `POST` | `/api/api-keys` | `ADMIN` | Генерация нового ключа `{ name }`. Возвращает `plainKey` (показывается пользователю 1 раз) и метаданные. |
| `DELETE` | `/api/api-keys/:id` | `ADMIN` | Отзыв (деактивация/удаление) API-ключа. |
