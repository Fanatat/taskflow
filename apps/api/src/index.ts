import { createApp } from './app'
import { connectPostgres, type Db } from './db'
import { initialize } from './migrate'

let database: Promise<Db> | undefined
const app = createApp({
  database() {
    const url = process.env.DATABASE_URL || process.env.POSTGRES_URL
    if (!url) throw new Error('DATABASE_URL is missing')
    return database ??= (async () => {
      const db = connectPostgres(url)
      try {
        await initialize(db)
        return db
      } catch (error) {
        await db.$client.end({ timeout: 1 })
        throw error
      }
    })().catch(error => {
      database = undefined
      throw error
    })
  },
  secret: () => process.env.JWT_SECRET ?? '',
  origins: (process.env.CORS_ORIGINS ?? '').split(',').map(origin => origin.trim()).filter(Boolean),
  protectDemo: process.env.PROTECT_DEMO_ACCOUNTS !== 'false',
})

export default app
