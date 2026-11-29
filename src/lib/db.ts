import "server-only";
import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const globalForDb = globalThis as unknown as { caseLocal?: Promise<PGlite> };

let pool: pg.Pool | undefined;

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

function dataDir(): string {
  return process.env.CASE_DATA_DIR?.trim() || path.join(process.cwd(), ".data", "pglite");
}

async function startLocal(): Promise<PGlite> {
  const dir = dataDir();
  await mkdir(dir, { recursive: true });
  const db = new PGlite(dir);
  await db.exec(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const migrationsDir = path.join(process.cwd(), "migrations");
  const files = (await readdir(migrationsDir).catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
  const applied = await db.query<{ name: string }>("select name from schema_migrations");
  const done = new Set(applied.rows.map((row) => row.name));
  for (const file of files) {
    if (done.has(file)) continue;
    const sqlText = await readFile(path.join(migrationsDir, file), "utf8");
    await db.exec("begin");
    try {
      await db.exec(sqlText);
      await db.query("insert into schema_migrations (name) values ($1)", [file]);
      await db.exec("commit");
    } catch (error) {
      await db.exec("rollback");
      throw error;
    }
  }
  return db;
}

function localDb(): Promise<PGlite> {
  globalForDb.caseLocal ??= startLocal().catch((error: unknown) => {
    globalForDb.caseLocal = undefined;
    throw error;
  });
  return globalForDb.caseLocal;
}

function getPool(): pg.Pool {
  const url = databaseUrl();
  pool ??= new pg.Pool({ connectionString: url, max: 5 });
  return pool;
}

export const sql: Query = async (text, params = []) => {
  if (databaseUrl() !== "") {
    const result = await getPool().query(text, params);
    return result.rows;
  }
  const result = await (await localDb()).query(text, params);
  return result.rows;
};

export async function withClient<T>(fn: (query: Query) => Promise<T>): Promise<T> {
  if (databaseUrl() !== "") {
    const client = await getPool().connect();
    try {
      await client.query("begin");
      const result = await fn(async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
        const queried = await client.query(text, params);
        return queried.rows as T[];
      });
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  const db = await localDb();
  await db.exec("begin");
  try {
    const result = await fn(async <T = Record<string, unknown>>(text: string, params: unknown[] = []) => {
      const queried = await db.query<T>(text, params);
      return queried.rows;
    });
    await db.exec("commit");
    return result;
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }
}
