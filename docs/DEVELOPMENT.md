# TaskFlow · запуск, проверка и публикация

TaskFlow — русскоязычный командный трекер с канбан-доской, поиском и фильтрами, комментариями, архивом, управлением пользователями и HTTP API.

[Исходники на GitHub](https://github.com/Fanatat/taskflow) · [Публичное демо](https://fanatat.github.io/taskflow/) · [Статус API](https://taskflow-bice-xi.vercel.app/api/health)

| Компонент | Стек | Размещение |
| --- | --- | --- |
| [Интерфейс](../apps/web) | React 19, Vite, TypeScript, Tailwind CSS, dnd-kit | GitHub Pages |
| [API](../apps/api) | Hono, Zod, Drizzle ORM | Vercel Functions |
| Данные | PostgreSQL, миграция и демо-данные при первом запуске | Neon |
| [Общие схемы](../packages/shared) | TypeScript и Zod | npm workspace |

## Локальный запуск

Нужны Node.js 22.12 или новее, npm и доступ к npm registry на время установки. Распакуйте ZIP и откройте терминал в папке с package.json. Выполните одну команду.

~~~text
npm start
~~~

Команда устанавливает зависимости из package-lock.json, подготавливает локальную PostgreSQL через PGlite, загружает демонстрационные данные и запускает API и интерфейс. Она работает с настройками по умолчанию прямо после распаковки.

Откройте [TaskFlow локально](http://127.0.0.1:5173). API доступен на порту 8787. При первом запуске создаются четыре колонки, четыре пользователя, восемь активных задач, архивная задача, комментарии и запись демонстрационного API-ключа. Для запросов создайте свой ключ в интерфейсе.

Локальные данные остаются в .data/taskflow между запусками. Остановить приложение можно через Ctrl+C. После установки можно запускать его командой npm run dev. Для своей PostgreSQL задайте DATABASE_URL в .env по образцу .env.example.

| Роль | Email | Пароль |
| --- | --- | --- |
| Администратор | admin@taskflow.ru | Admin123! |
| Участник | maria@taskflow.ru | Member123! |
| Участник | alexey@taskflow.ru | Member123! |
| Участник | dmitry@taskflow.ru | Member123! |

У публичной демонстрации общая база. Используйте вымышленные данные. Переменная PROTECT_DEMO_ACCOUNTS защищает четыре входные учётные записи от изменения и удаления в облачном демо. Администратор может управлять пользователями, добавленными через интерфейс.

### Проверки

~~~bash
npm test
npm run build
npx playwright install chromium
npm run test:e2e
~~~

Vitest проверяет API на изолированной PostgreSQL через PGlite. Playwright запускает отдельные API и frontend и проверяет основные сценарии участника, администратора и мобильную доску.

## Публикация

1. Импортируйте Fanatat/taskflow в Vercel через Import Single Projects и выберите api. Укажите Root Directory apps/api и Framework Preset Other. Разрешите включать файлы за пределами Root Directory для npm workspace. Команда npm run build:vercel уже задана в apps/api/vercel.json. [Настройка сборки Vercel](https://vercel.com/docs/builds/configure-a-build)
2. Подключите к проекту Neon PostgreSQL на бесплатном плане. Интеграция задаст DATABASE_URL или POSTGRES_URL. Для отдельной базы Neon добавьте DATABASE_URL со строкой подключения в Environment Variables → Production. [Интеграция Neon](https://vercel.com/marketplace/neon)
3. В Production добавьте JWT_SECRET со свежим случайным значением (openssl rand -hex 32). Для этого проекта по умолчанию разрешён origin https://fanatat.github.io. Для своего домена задайте CORS_ORIGINS. Выполните Redeploy. На публичном Production-домене GET /api/health должен вернуть {"status":"ok","database":"ok"}.
4. На GitHub в Settings → Pages выберите GitHub Actions. В Settings → Secrets and variables → Actions → Variables добавьте VITE_API_BASE_URL со значением https://<проект>.vercel.app. Запустите Test and deploy GitHub Pages. Workflow запускает тесты, собирает интерфейс и публикует только apps/web/dist. [Настройка GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

Адреса интерфейса используют HashRouter. Можно открывать и обновлять ссылки вида /taskflow/#/board напрямую. Браузер передаёт JWT в Authorization: Bearer. «Запомнить меня» сохраняет сессию на 30 дней. Сессия на 12 часов хранится в текущей вкладке. Выход отзывает её в базе.

## Ручная приёмка

### Участник

1. Войдите как maria@taskflow.ru. В меню доступны «Доска задач», «Архив» и «API и настройки».
2. Создайте задачу с описанием, исполнителем, сроком и тегом. Перетащите её в «В работе» и обновите страницу. Проверьте колонку и порядок.
3. Откройте карточку, добавьте комментарий и отредактируйте задачу. Архивируйте её, затем восстановите из «Архива». Она вернётся в последнюю колонку.
4. Получите JWT через /api/auth/login и проверьте, что POST /api/users с этим токеном возвращает 403.

### Администратор

1. Войдите как admin@taskflow.ru. Откройте «Пользователи», добавьте тестового участника и поменяйте его роль. Попытка понизить свою роль возвращает ошибку.
2. Отключите созданного пользователя и проверьте, что правильный пароль приводит к 403.
3. В «API и настройки» создайте ключ, скопируйте его и выполните GET /api/tasks. Отзовите ключ и повторите запрос, чтобы получить 401.
4. Архивируйте свою тестовую задачу, удалите её из архива и убедитесь, что строка исчезла.

## HTTP API

Передавайте заголовок Authorization: Bearer <JWT или API-ключ>. Ключ действует с текущими правами своего владельца. Полный токен ключа выдаётся при создании. В базе хранятся хеш SHA-256 и короткие фрагменты для отображения. Пароли хешируются с bcrypt.

~~~bash
API=http://localhost:8787
TOKEN=$(curl -fsS "$API/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d '{"email":"maria@taskflow.ru","password":"Member123!"}' | jq -r '.token')

curl -fsS "$API/api/tasks?columnSlug=in_progress&archived=false" \
  -H "Authorization: Bearer $TOKEN"

curl -i -X POST "$API/api/users" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{}'
# 403 Forbidden
~~~

Для запроса с API-ключом подставьте его вместо JWT.

~~~bash
curl -fsS "$API/api/tasks" \
  -H "Authorization: Bearer $TASKFLOW_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"title":"Проверить интеграцию","columnSlug":"todo","tag":"Тестирование"}'
~~~

| Метод | Путь | Параметры и доступ |
| --- | --- | --- |
| GET | /api/health | Публичный статус API и БД |
| POST | /api/auth/login | email, password, rememberMe. Ответ содержит user, token, expiresAt |
| GET | /api/auth/me | Текущий пользователь |
| POST | /api/auth/logout | Отзывает текущую JWT-сессию |
| GET | /api/columns | Список колонок |
| GET | /api/tasks | archived=false, true или all, columnId, columnSlug, assigneeId, tag, search |
| POST | /api/tasks | title, description, columnId или columnSlug, assigneeId, dueDate, tag |
| GET | /api/tasks/:id | Карточка с комментариями |
| PATCH | /api/tasks/:id | Изменение полей задачи. null очищает исполнителя, срок или тег |
| PATCH | /api/tasks/:id/move | columnId и position с нуля |
| POST | /api/tasks/:id/archive | Архивирует задачу |
| POST | /api/tasks/:id/restore | Восстанавливает задачу в прежнюю колонку |
| DELETE | /api/tasks/:id | Окончательно удаляет архивную задачу. ADMIN |
| GET | /api/tasks/:id/comments | Комментарии с авторами |
| POST | /api/tasks/:id/comments | body |
| DELETE | /api/comments/:id | Автор комментария или ADMIN |
| GET | /api/users | Для MEMBER список активных исполнителей. Для ADMIN список и метрики |
| POST | /api/users | name, email, password, role. ADMIN |
| PATCH | /api/users/:id | name, email, password, role, isActive. ADMIN |
| DELETE | /api/users/:id | Удаляет пользователя. ADMIN |
| GET | /api/api-keys | Метаданные ключей. ADMIN |
| POST | /api/api-keys | name. Возвращает метаданные и plainKey. ADMIN |
| DELETE | /api/api-keys/:id | Отзывает ключ. ADMIN |

Ошибки API возвращают объект {"error":{"code":"VALIDATION_ERROR","message":"Укажите заголовок","details":{"title":["Укажите заголовок"]}}}. Для отсутствующего или истёкшего токена используется 401, для недостаточных прав 403, для конфликтующего email 409.

Визуальные материалы и исходное задание находятся в [assets/concept-art](../assets/concept-art), [prototype](../prototype) и [ТЗ](../TASKFLOW_TZ_CLAUDE_CODEX.md).
