import { sql } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>
export type Transaction = Parameters<Parameters<Db['transaction']>[0]>[0]

export function connectPostgres(url: string) {
  return drizzle(postgres(url, { prepare: false, max: 4, idle_timeout: 20, connect_timeout: 10 }), { schema })
}

export async function lockChanges(tx: Transaction) {
  await tx.execute(sql`select pg_advisory_xact_lock(547201, 1)`)
}
