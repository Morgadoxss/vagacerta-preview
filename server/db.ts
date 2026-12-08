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
 * - saved_jobs: vagas salvas (favoritas) de cada usuário.
 * - job_alerts: alertas de vaga nova por e-mail de cada usuário.
 * - alert_notified: vagas já avisadas por alerta (não repete o aviso).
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
  last_login_at TEXT,
  google_id TEXT UNIQUE,
  auth_provider TEXT NOT NULL DEFAULT 'email'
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
CREATE TABLE IF NOT EXISTS saved_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL,
  job_json TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  UNIQUE(user_id, job_id)
);
CREATE TABLE IF NOT EXISTS job_alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  query TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  min_salary INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alert_notified (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alert_id TEXT NOT NULL REFERENCES job_alerts(id) ON DELETE CASCADE,
  job_id TEXT NOT NULL,
  notified_at TEXT NOT NULL,
  PRIMARY KEY(user_id, alert_id, job_id)
);
CREATE INDEX IF NOT EXISTS idx_otps_user ON otps(user_id, purpose, used);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_saved_jobs_user ON saved_jobs(user_id, saved_at);
CREATE INDEX IF NOT EXISTS idx_job_alerts_user ON job_alerts(user_id, active);
`;

// Migrações leves para bancos já criados (o CREATE TABLE IF NOT EXISTS não
// altera tabelas existentes): contas do Google não têm senha e guardam o
// google_id para vincular o login. Erro de "coluna já existe" é ignorado.
const USER_MIGRATIONS = [
  'ALTER TABLE users ADD COLUMN google_id TEXT',
  'ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT \'email\'',
];

async function runUserMigrations(
  execSql: (sql: string) => Promise<void> | void,
): Promise<void> {
  // Contas criadas só pelo Google guardam um hash aleatório inutilizável
  // em password_hash (ninguém sabe a senha): o login por senha continua
  // impossível para elas e a coluna segue NOT NULL nos bancos antigos.
  for (const sql of USER_MIGRATIONS) {
    try {
      await execSql(sql);
    } catch {
      // coluna já existe: nada a fazer
    }
  }
}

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
  await runUserMigrations(async (sql) => {
    db.exec(sql);
  });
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
    await runUserMigrations(async (sql) => {
      await client.query(sql);
    });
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
