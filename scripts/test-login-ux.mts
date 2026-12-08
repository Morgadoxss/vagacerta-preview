/**
 * Teste do redirecionamento de login sem conta + timeout de auth.
 * Uso: npx tsx scripts/test-login-ux.mts
 *
 * Parte 1 (servidor): login com e-mail sem conta → 404 ACCOUNT_NOT_FOUND;
 * senha errada → 401 genérico (sem código); esqueci a senha sem conta →
 * 404 ACCOUNT_NOT_FOUND; com conta → 200 genérico; fluxo OTP intacto.
 *
 * Parte 2 (cliente): fetchWithTimeout do src/services/auth.ts aborta uma
 * requisição lenta e lança ApiError com mensagem legível — é esse timeout
 * que impede a tela de ficar presa no "Enviando código..." para sempre.
 * O estado busy é limpo pelo `finally` do submit() da LoginPage, que o
 * timeout passa a alcançar.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import {
  ApiError,
  fetchWithTimeout,
  REQUEST_TIMEOUT_MS,
  translateErrorMessage,
} from '../src/services/auth.js';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 3104;
const BASE = `http://127.0.0.1:${PORT}`;

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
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

const EMAIL = 'mae.teste@exemplo.com';
const GHOST = 'semconta@exemplo.com';

async function part1Server(): Promise<void> {
  console.log('\n=== Parte 1: servidor — sem conta, senha errada, esqueci a senha ===');
  const dbPath = '/tmp/vagacerta-test-login-ux.db';
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbPath + suffix);
    } catch {
      // não existia
    }
  }
  const server = startServer({
    SQLITE_PATH: dbPath,
    AUTH_SECRET: 'segredo-de-teste-login-ux',
    NODE_ENV: 'development',
  });
  try {
    check('servidor sobe e /api/health responde', await waitHealth());

    // 1. Login com e-mail sem conta.
    const noUser = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: GHOST, password: 'qualquer123' }),
    });
    check(
      'login sem conta → 404 ACCOUNT_NOT_FOUND (sinal de ir para o cadastro)',
      noUser.status === 404 && noUser.body.code === 'ACCOUNT_NOT_FOUND',
      JSON.stringify(noUser.body),
    );
    check(
      'mensagem do 404 diz para criar a conta',
      String(noUser.body.error ?? '').includes('Crie sua conta'),
      String(noUser.body.error ?? ''),
    );

    // 2. Registra a conta e tenta com senha errada.
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, password: 'SenhaMae123' }),
    });
    check('registrar conta de teste', reg.status === 201);
    const wrongPass = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, password: 'errada123' }),
    });
    check(
      'senha errada → 401 genérico, sem código (fica no login, não vai para o cadastro)',
      wrongPass.status === 401 &&
        String(wrongPass.body.error ?? '') === 'E-mail ou senha incorretos.' &&
        !wrongPass.body.code,
      JSON.stringify(wrongPass.body),
    );

    // 3. Login certo, mas sem SMTP: o fluxo OTP continua intacto — e o
    // log registra a falha (só o domínio, nunca o código).
    const loginOk = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, password: 'SenhaMae123' }),
    });
    check(
      'login certo sem SMTP → 503 EMAIL_NOT_CONFIGURED (fluxo OTP intacto)',
      loginOk.status === 503 && loginOk.body.code === 'EMAIL_NOT_CONFIGURED',
      JSON.stringify(loginOk.body),
    );
    check(
      'log registra a falha de envio do OTP com só o domínio',
      server.log.includes('[auth] Falha ao enviar OTP (login) para domínio exemplo.com'),
      server.log.split('\n').filter((l) => l.includes('[auth]')).join(' | '),
    );

    // 4. Esqueci a senha: sem conta → 404; com conta → 200 genérico.
    const forgotGhost = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: GHOST }),
    });
    check(
      'esqueci a senha sem conta → 404 ACCOUNT_NOT_FOUND',
      forgotGhost.status === 404 &&
        forgotGhost.body.code === 'ACCOUNT_NOT_FOUND',
      JSON.stringify(forgotGhost.body),
    );
    const forgotReal = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL }),
    });
    check(
      'esqueci a senha com conta → 200 genérico (não finge, não vaza)',
      forgotReal.status === 200 &&
        String(forgotReal.body.message ?? '').includes('Se houver uma conta'),
      JSON.stringify(forgotReal.body),
    );
  } finally {
    await stopServer(server);
  }
}

async function part2Timeout(): Promise<void> {
  console.log('\n=== Parte 2: cliente — timeout aborta requisição lenta ===');
  // Servidor lento que nunca responde dentro do prazo do teste.
  const slow = http.createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    }, 5000);
  });
  await new Promise<void>((resolve) => slow.listen(0, '127.0.0.1', resolve));
  const slowPort = (slow.address() as { port: number }).port;

  const fast = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{"ok":true}');
  });
  await new Promise<void>((resolve) => fast.listen(0, '127.0.0.1', resolve));
  const fastPort = (fast.address() as { port: number }).port;

  try {
    // Requisição rápida passa normal.
    const okRes = await fetchWithTimeout(
      `http://127.0.0.1:${fastPort}/x`,
      {},
      2000,
    );
    check('requisição rápida não é abortada', okRes.status === 200);

    // Requisição lenta é abortada com mensagem legível, não fica pendurada.
    const start = Date.now();
    let threw: unknown = null;
    try {
      await fetchWithTimeout(`http://127.0.0.1:${slowPort}/x`, {}, 300);
    } catch (err) {
      threw = err;
    }
    const elapsed = Date.now() - start;
    check(
      'requisição lenta é abortada em ~300ms (não fica presa)',
      threw instanceof ApiError &&
        String(threw.message).includes('demorou demais') &&
        elapsed < 2000,
      `ApiError=${threw instanceof ApiError}, ${elapsed}ms`,
    );

    // O timeout padrão tem que cobrir o cold start do Render gratuito
    // (50s+ para acordar): 90s, e nenhum erro de timeout pode vazar em
    // inglês para o usuário ("Connection timeout" da mãe do Guilherme).
    check(
      'timeout padrão de auth é 90s (cobre o cold start do Render)',
      REQUEST_TIMEOUT_MS === 90_000,
      `${REQUEST_TIMEOUT_MS}ms`,
    );
    check(
      '"Connection timeout" vira mensagem em pt-BR',
      translateErrorMessage('Connection timeout').includes('demorou demais') &&
        !/timeout/i.test(translateErrorMessage('Connection timeout')),
      translateErrorMessage('Connection timeout'),
    );
    check(
      'mensagem de timeout fala do servidor adormecido',
      translateErrorMessage('Connection timeout').includes('adormecido'),
    );
  } finally {
    slow.close();
    fast.close();
  }
}

async function part3SuccessLog(): Promise<void> {
  console.log('\n=== Parte 3: log de envio com SMTP real (local) ===');
  // Servidor SMTP mínimo (mesmo padrão do test-auth.mts): aceita a
  // mensagem e guarda o corpo para ler o código enviado.
  const net = await import('node:net');
  let captured = '';
  let dataMode = false;
  let authStep = 0;
  const smtp = net.createServer((socket) => {
    socket.write('220 localhost ESMTP teste\r\n');
    let buf = '';
    socket.on('data', (chunk: Buffer) => {
      buf += chunk.toString();
      let idx: number;
      while ((idx = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        if (dataMode) {
          if (line === '.') {
            dataMode = false;
            socket.write('250 OK\r\n');
          } else {
            captured += line + '\n';
          }
          continue;
        }
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-localhost\r\n250 AUTH LOGIN\r\n');
        } else if (upper.startsWith('AUTH LOGIN')) {
          authStep = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (authStep === 1) {
          authStep = 2;
          socket.write('334 UGFzc3dvcmQ6\r\n');
        } else if (authStep === 2) {
          authStep = 0;
          socket.write('235 Autenticado\r\n');
        } else if (upper.startsWith('MAIL FROM')) {
          socket.write('250 OK\r\n');
        } else if (upper.startsWith('RCPT TO')) {
          socket.write('250 OK\r\n');
        } else if (upper.startsWith('DATA')) {
          dataMode = true;
          socket.write('354 Fim com ponto sozinho numa linha\r\n');
        } else if (upper.startsWith('QUIT')) {
          socket.write('221 Tchau\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });
  await new Promise<void>((resolve) => smtp.listen(2526, '127.0.0.1', resolve));

  const dbPath = '/tmp/vagacerta-test-login-ux-smtp.db';
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbPath + suffix);
    } catch {
      // não existia
    }
  }
  const server = startServer({
    SQLITE_PATH: dbPath,
    AUTH_SECRET: 'segredo-de-teste-login-ux-smtp',
    NODE_ENV: 'production',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '2526',
    SMTP_SECURE: 'false',
    SMTP_USER: 'teste@vagacerta.local',
    SMTP_PASS: 'senha-de-teste',
    SMTP_FROM: 'teste@vagacerta.local',
  });
  try {
    check('servidor com SMTP sobe', await waitHealth());
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, password: 'SenhaMae123' }),
    });
    check('registrar conta com SMTP', reg.status === 201);
    const login = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL, password: 'SenhaMae123' }),
    });
    check('login com SMTP envia o código (200)', login.status === 200, JSON.stringify(login.body));

    // Lê o código do e-mail capturado para provar que ele NÃO está no log.
    const decodeQP = (text: string): string => {
      const flat = text.replace(/=\n/g, '');
      const bufs: Buffer[] = [];
      for (const part of flat.split(/(=[0-9A-Fa-f]{2})/g)) {
        if (/^=[0-9A-Fa-f]{2}$/.test(part)) {
          bufs.push(Buffer.from([parseInt(part.slice(1), 16)]));
        } else if (part) {
          bufs.push(Buffer.from(part, 'utf8'));
        }
      }
      return Buffer.concat(bufs).toString('utf8');
    };
    let code = '';
    for (let i = 0; i < 10 && !code; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const m = decodeQP(captured).match(/código é:\s*(\d{6})/);
      if (m) code = m[1];
    }
    check('código chegou por SMTP de verdade', Boolean(code));
    check(
      'log registra o sucesso do envio com só o domínio',
      server.log.includes('[auth] OTP enviado (login) para domínio exemplo.com'),
      server.log.split('\n').filter((l) => l.includes('[auth]')).join(' | '),
    );
    check(
      'log do servidor nunca contém o código OTP',
      Boolean(code) && !server.log.includes(code),
      code ? `código ${code} ausente do log` : 'sem código capturado',
    );
  } finally {
    await stopServer(server);
    smtp.close();
  }
}

await part1Server();
await part2Timeout();
await part3SuccessLog();

const failed = results.filter((r) => !r.ok);
console.log(`\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
