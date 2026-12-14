import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "./schema";

function createDb() {
  const client = createClient({
    url: process.env.TURSO_DATABASE_URL ?? "file:local.db",
    authToken: process.env.TURSO_AUTH_TOKEN,
  });
  return drizzle({ client, schema });
}

type DbInstance = ReturnType<typeof createDb>;

const globalForDb = globalThis as unknown as {
  db: DbInstance | undefined;
};

export const db = globalForDb.db ?? createDb();

/**
 * db.transaction のコールバックが受け取る tx。
 * 読んだ値で書き込みを決める関数は、引数をこの型にする。db は rollback を持たず
 * 代入できないので、transaction の外から呼ぶと型エラーになる
 */
export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

if (process.env.NODE_ENV !== "production") {
  globalForDb.db = db;
}
