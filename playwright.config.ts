import { defineConfig } from '@playwright/test'

const api = 'http://127.0.0.1:18787'
const web = 'http://127.0.0.1:15173'

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 30000,
  use: { baseURL: web, viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'npm exec -w @taskflow/api -- tsx src/dev.ts',
      env: { PORT: '18787', PGLITE_DIR: 'memory://', CORS_ORIGINS: web, DATABASE_URL: '' },
      url: api + '/api/health',
      timeout: 30000,
    },
    {
      command: 'npm run dev -w @taskflow/web -- --port 15173',
      env: { VITE_API_BASE_URL: api },
      url: web,
      timeout: 30000,
    },
  ],
})
