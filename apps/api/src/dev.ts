import { mkdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { serve } from '@hono/node-server'
import { createApp } from './app'
import { connectPostgres, type Db } from './db'
import { initialize } from './migrate'
import * as schema from './schema'

const url = process.env.DATABASE_URL
const dataDir = process.env.PGLITE_DIR ?? '../../.data/taskflow'
const diskPath = dataDir.replace(/^file:\/\//, '')
if (!url && diskPath && !diskPath.includes('://')) {
  await mkdir(diskPath, { recursive: true })
}
const embedded = url ? undefined : new PGlite(dataDir)
const db: Db = url ? connectPostgres(url) : drizzle(embedded!, { schema })
await initialize(db)
const app = createApp({
  database: async () => db,
  secret: () => process.env.JWT_SECRET || 'taskflow-local-development-only-0123456789',
  origins: (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(origin => origin.trim()),
  protectDemo: process.env.PROTECT_DEMO_ACCOUNTS === 'true',
})

const server = serve({
  fetch: app.fetch,
  hostname: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 8787),
}, address => console.log('TaskFlow API http://' + address.address + ':' + address.port))

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => server.close(async () => {
    await embedded?.close()
    process.exit(0)
  }))
}
