/** Postgres access. The function connects as the table owner; browsers have no table access at all (row level security). */
import postgres from "postgres";
import { config } from "./config.ts";

// deno-lint-ignore no-explicit-any
export type Row = any;

export const sql = postgres(config.databaseUrl, {
  max: 3,
  idle_timeout: 20,
  connect_timeout: 10,
  prepare: false, // keeps this compatible with Supabase's transaction pooler
  onnotice: () => {},
  types: {
    number: { to: 1700, from: [20, 1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
    day: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x }, // dates stay "2026-12-23"
  },
});

/** One transaction. Commits when the callback returns, rolls back on any exception. */
export type Tx = postgres.TransactionSql<{ number: number; day: string }>;
export const transaction = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => sql.begin(work) as Promise<T>;

export async function one(query: PromiseLike<Row[]>): Promise<Row | undefined> {
  return (await query)[0];
}

export async function setting(tx: Tx, key: string): Promise<Row> {
  return (await one(tx`select value from app_settings where key = ${key}`))?.value;
}
