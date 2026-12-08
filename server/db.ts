/**
 * Banco de dados do VagaCerta — SQLite por padrão, Postgres se DATABASE_URL
 * estiver configurada. Criação das tabelas automática na inicialização.
 *
 * Tabelas:
 * - users: uma conta por e-mail (UNIQUE), senha só como hash.
 * - otps: códigos de 6 dígitos com hash, expiração, tentativas e uso único.
 * - sessions: tokens de sessão (só o hash do token é guardado) p/ revogação.
 * - user_data: dados de cada usuário (currículo, adaptações, cartas,
 *   candidaturas) com user_id como chave primária e FK para users(id).
 *   Nenhum registro existe sem dono.
 *
 * O arquivo SQLite padrão é server/data/vagacerta.db (ignorado pelo git).
 * Em hospedagem gratuita com disco efêmero o SQLite pode se perder num
 * reinício — para produção, use Postgres (DATABASE_URL).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Db {
  kind: 'sqlite' | 'postgres';
  run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
  get<T>(sql: string, params?: unknown[]): Promise<T | undefined>;
  all<T>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS otps (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_data (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  resume_json TEXT NOT NULL DEFAULT '{}',
  adapted_json TEXT NOT NULL DEFAULT '[]',
  letters_json TEXT NOT NULL DEFAULT '[]',
  applications_json TEXT NOT NULL DEFAULT '[]',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otps_user ON otps(user_id, purpose, used);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
`;

function toPgPlaceholders(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

async function createSqliteDb(dbPath: string): Promise<Db> {
  const { DatabaseSync } = await import('node:sqlite');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);
  return {
    kind: 'sqlite',
    async run(sql: string, params: unknown[] = []) {
      const info = db.prepare(sql).run(...(params as never[]));
      return { changes: Number(info.changes) };
    },
    async get<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).get(...(params as never[])) as T | undefined;
    },
    async all<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).all(...(params as never[])) as T[];
    },
    async exec(sql: string) {
      db.exec(sql);
    },
    async close() {
      db.close();
    },
  };
}

async function createPostgresDb(url: string): Promise<Db> {
  const { Pool } = await import('pg');
  const pool = new Pool({ connectionString: url, max: 5 });
  const client = await pool.connect();
  try {
    await client.query(SCHEMA);
  } finally {
    client.release();
  }
  return {
    kind: 'postgres',
    async run(sql: string, params: unknown[] = []) {
      const res = await pool.query(toPgPlaceholders(sql), params as never[]);
      return { changes: res.rowCount ?? 0 };
    },
    async get<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(toPgPlaceholders(sql), params as never[]);
      return res.rows[0] as T | undefined;
    },
    async all<T>(sql: string, params: unknown[] = []) {
      const res = await pool.query(toPgPlaceholders(sql), params as never[]);
      return res.rows as T[];
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async close() {
      await pool.end();
    },
  };
}

let dbPromise: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const databaseUrl = process.env.DATABASE_URL?.trim();
      if (databaseUrl) {
        console.log('[db] Usando Postgres (DATABASE_URL configurada).');
        return createPostgresDb(databaseUrl);
      }
      const __dirname = path.dirname(fileURLToPath(import.meta.url));
      const dbPath =
        process.env.SQLITE_PATH?.trim() ||
        path.resolve(__dirname, 'data', 'vagacerta.db');
      console.log(`[db] Usando SQLite em ${dbPath}.`);
      return createSqliteDb(dbPath);
    })();
  }
  return dbPromise;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}
