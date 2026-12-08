/**
 * Teste do fallback SMTP (587 -> 465) do envio de OTP.
 * Uso: npx tsx scripts/test-smtp-fallback.mts
 *
 * Contexto: no Render, TODAS as tentativas de OTP falharam com
 * "Connection timeout" na porta 587 do Gmail — o servidor nem conectava.
 * O envio agora tenta a porta configurada e, se a conexão falhar, tenta
 * a outra porta padrão do Gmail (587 <-> 465), sempre forçando IPv4.
 *
 * Parte 1 (unidade): getSmtpCandidates com env diferentes + decisão de
 * retry (erro de conexão tenta de novo; erro de credencial, não).
 * Parte 2 (ao vivo): servidor com SMTP_HOST=127.0.0.1 e SMTP_PORT=587 sem
 * nenhum servidor SMTP ouvindo — o login deve tentar as DUAS portas
 * (o log mostra "(porta 587)" e "(porta 465)") e falhar com 500, em vez
 * de morrer na primeira tentativa. O envio com SMTP funcionando continua
 * coberto pelo test-login-ux.mts (parte 3, porta customizada 2526).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import {
  getSmtpCandidates,
  isRetryableSmtpError,
} from '../server/auth.js';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 3106;
const BASE = `http://127.0.0.1:${PORT}`;

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function part1Unit(): void {
  console.log('\n=== Parte 1: candidatos e decisão de retry ===');
  const base = {
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_USER: 'teste@gmail.com',
    SMTP_PASS: 'x',
  };

  const def = getSmtpCandidates({ ...base });
  check(
    'padrão (sem SMTP_PORT) tenta 587 e depois 465 com TLS',
    def.length === 2 &&
      def[0].port === 587 && def[0].secure === false &&
      def[1].port === 465 && def[1].secure === true,
    JSON.stringify(def),
  );

  const alt = getSmtpCandidates({ ...base, SMTP_PORT: '465', SMTP_SECURE: 'true' });
  check(
    'SMTP_PORT=465 inverte: tenta 465 e depois 587',
    alt.length === 2 &&
      alt[0].port === 465 && alt[0].secure === true &&
      alt[1].port === 587 && alt[1].secure === false,
    JSON.stringify(alt),
  );

  const custom = getSmtpCandidates({ ...base, SMTP_HOST: '127.0.0.1', SMTP_PORT: '2526' });
  check(
    'porta customizada (ex.: teste local) não ganha fallback',
    custom.length === 1 && custom[0].port === 2526,
    JSON.stringify(custom),
  );

  const timeoutErr = Object.assign(new Error('Connection timeout'), { code: 'ETIMEDOUT' });
  check('"Connection timeout" / ETIMEDOUT vale retry', isRetryableSmtpError(timeoutErr));
  check(
    'ECONNREFUSED vale retry',
    isRetryableSmtpError(Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })),
  );
  check(
    'erro de credencial (EAUTH / 535) NÃO vale retry',
    !isRetryableSmtpError(Object.assign(new Error('Invalid login: 535 Incorrect authentication data'), { code: 'EAUTH' })),
  );
}

async function req(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, body };
}

async function waitHealth(timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return true;
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

interface ServerHandle {
  proc: ChildProcess;
  log: string;
}
function startServer(env: Record<string, string>): ServerHandle {
  const proc = spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const handle: ServerHandle = { proc, log: '' };
  proc.stdout?.on('data', (d: Buffer) => {
    handle.log += d.toString();
  });
  proc.stderr?.on('data', (d: Buffer) => {
    handle.log += d.toString();
  });
  return handle;
}

async function stopServer(handle: ServerHandle): Promise<void> {
  try {
    if (handle.proc.pid) process.kill(-handle.proc.pid, 'SIGTERM');
  } catch {
    handle.proc.kill('SIGTERM');
  }
  await new Promise((r) => setTimeout(r, 800));
  try {
    if (handle.proc.pid) process.kill(-handle.proc.pid, 'SIGKILL');
  } catch {
    // já morreu
  }
}

async function part2Live(): Promise<void> {
  console.log('\n=== Parte 2: ao vivo — as duas portas são tentadas ===');
  const dbPath = '/tmp/vagacerta-test-smtp-fallback.db';
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbPath + suffix);
    } catch {
      // não existia
    }
  }
  // SMTP_HOST local, porta 587, sem nenhum servidor SMTP ouvindo: a
  // primeira tentativa morre com ECONNREFUSED e o fallback tem que
  // tentar a 465 (que também morre) — o log tem que mostrar as duas.
  const server = startServer({
    SQLITE_PATH: dbPath,
    AUTH_SECRET: 'segredo-de-teste-smtp-fallback',
    NODE_ENV: 'production',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: 'teste@vagacerta.local',
    SMTP_PASS: 'senha-de-teste',
    SMTP_FROM: 'teste@vagacerta.local',
  });
  try {
    check('servidor com SMTP sobe', await waitHealth());
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'mae.teste@exemplo.com', password: 'SenhaMae123' }),
    });
    check('registrar conta de teste', reg.status === 201);
    const login = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'mae.teste@exemplo.com', password: 'SenhaMae123' }),
    });
    check(
      'login com SMTP morto falha (500), não finge que enviou',
      login.status >= 500,
      `status=${login.status} ${JSON.stringify(login.body)}`,
    );
    check(
      'log mostra a tentativa na porta 587',
      server.log.includes('(porta 587)'),
      server.log.split('\n').filter((l) => l.includes('[auth]')).join(' | '),
    );
    check(
      'log mostra a tentativa de fallback na porta 465',
      server.log.includes('(porta 465)'),
      server.log.split('\n').filter((l) => l.includes('[auth]')).join(' | '),
    );
    check(
      'log de falha não contém senha nem código',
      !server.log.includes('senha-de-teste'),
      'sem credencial no log',
    );
  } finally {
    await stopServer(server);
  }
}

part1Unit();
await part2Live();

const failed = results.filter((r) => !r.ok);
console.log(`\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
