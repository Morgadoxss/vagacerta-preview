/**
 * Teste da entrega do código de 6 dígitos pelo Supabase Auth.
 * Uso: npx tsx scripts/test-supabase.mts
 *
 * Contexto: no Render gratuito a saída SMTP está bloqueada (todas as
 * tentativas de OTP falharam com "Connection timeout" nas portas 587 e
 * 465, 2026-12-08) e o SendGrid foi adicionado depois, mas o dono do
 * site preferiu o Supabase. O Supabase Auth envia o código a partir
 * dos servidores dele (HTTPS), então funciona a partir do Render.
 *
 * Escopo: só a entrega do e-mail. O app mantém senhas (bcrypt),
 * sessões (token HMAC) e o Postgres do Render. O Supabase Auth só
 * envia e verifica o código; o servidor valida o access_token com a
 * service role key antes de emitir a sessão do app.
 *
 * Parte 1 (unidade): escolha do provedor (getAuthProvider,
 * getEmailProvider), tradução de erros do Supabase para pt-BR.
 * Parte 2 (ao vivo): um stub HTTP local imita o Supabase Auth
 * (GET /auth/v1/user) e o servidor sobe com SUPABASE_URL apontando
 * para ele. Testa: health com authProvider=supabase, config pública
 * sem a service role key, login sem enviar OTP do app, verificação
 * por token (válido, de outro e-mail e inválido), esqueci a senha e
 * redefinição por token. Nenhum e-mail de verdade é enviado e nenhum
 * projeto real do Supabase é usado.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { getEmailProvider } from '../server/auth.js';
import {
  SUPABASE_OTP_VALIDITY_MINUTES,
  getAuthProvider,
  isSupabaseConfigured,
} from '../server/supabase.js';
import { translateSupabaseError } from '../src/services/supabase.js';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 3108;
const STUB_PORT = 3208;
const BASE = `http://127.0.0.1:${PORT}`;

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function part1Unit(): Promise<void> {
  console.log('\n=== Parte 1: escolha do provedor e erros em pt-BR ===');
  const sbEnv = {
    SUPABASE_URL: 'https://xxxx.supabase.co',
    SUPABASE_ANON_KEY: 'anon-falsa',
    SUPABASE_SERVICE_ROLE_KEY: 'service-falsa',
  };
  check('com Supabase → authProvider=supabase', getAuthProvider(sbEnv) === 'supabase');
  check('com Supabase → emailProvider=supabase', getEmailProvider(sbEnv) === 'supabase');
  check(
    'com Supabase + SendGrid → Supabase ganha (código)',
    getEmailProvider({ ...sbEnv, SENDGRID_API_KEY: 'SG.x' }) === 'supabase',
  );
  check('sem Supabase → authProvider=custom', getAuthProvider({}) === 'custom');
  check(
    'sem Supabase, com SendGrid → emailProvider=sendgrid',
    getEmailProvider({ SENDGRID_API_KEY: 'SG.x' }) === 'sendgrid',
  );
  check('sem nada → emailProvider=none', getEmailProvider({}) === 'none');
  check(
    'só URL, sem service role → não configurado',
    !isSupabaseConfigured({ SUPABASE_URL: 'https://xxxx.supabase.co' }),
  );
  check(
    'só service role, sem URL → não configurado',
    !isSupabaseConfigured({ SUPABASE_SERVICE_ROLE_KEY: 'x' }),
  );
  check(
    'validade do código do Supabase é 60 minutos',
    SUPABASE_OTP_VALIDITY_MINUTES === 60,
  );

  check(
    'erro de rate limit vira pt-BR com espera',
    translateSupabaseError(new Error('Email rate limit exceeded')).message.includes('Aguarde'),
  );
  check(
    'código expirado vira pt-BR',
    translateSupabaseError(new Error('Token has expired')).message.includes('expirado'),
  );
  check(
    'código inválido vira genérico em pt-BR',
    translateSupabaseError(new Error('Token is invalid')).message === 'Código incorreto ou expirado.',
  );
  check(
    'usuário sem conta vira criar conta',
    translateSupabaseError(new Error('User not found')).message.includes('Crie sua conta'),
  );
  check(
    'erro desconhecido não vaza inglês técnico',
    !/supabase|token|otp/i.test(translateSupabaseError(new Error('boom')).message),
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

/**
 * Stub mínimo do Supabase Auth (GoTrue): só o que o servidor usa —
 * GET /auth/v1/user valida o access_token e devolve o usuário.
 */
function startSupabaseStub(): http.Server {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/auth/v1/user') {
      const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
      if (token === 'sb-token-valido') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'sb-user-1', email: 'sb.teste@exemplo.com' }));
        return;
      }
      if (token === 'sb-token-outro-email') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'sb-user-2', email: 'outra@exemplo.com' }));
        return;
      }
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'invalid token' }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'not found' }));
  });
}

async function part2Live(): Promise<void> {
  console.log('\n=== Parte 2: ao vivo — servidor + stub do Supabase ===');
  const stub = startSupabaseStub();
  await new Promise<void>((resolve) => stub.listen(STUB_PORT, '127.0.0.1', resolve));
  const dbPath = '/tmp/vagacerta-test-supabase.db';
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbPath + suffix);
    } catch {
      // não existia
    }
  }
  const server = startServer({
    SQLITE_PATH: dbPath,
    AUTH_SECRET: 'segredo-de-teste-supabase',
    NODE_ENV: 'production',
    SUPABASE_URL: `http://127.0.0.1:${STUB_PORT}`,
    SUPABASE_ANON_KEY: 'anon-falsa-de-teste',
    SUPABASE_SERVICE_ROLE_KEY: 'service-falsa-de-teste',
    // Sem SendGrid e sem SMTP: o código SÓ pode vir do Supabase.
    SENDGRID_API_KEY: '',
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
  });
  try {
    check('servidor com Supabase sobe', await waitHealth());
    const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
    check(
      '/api/health mostra authProvider=supabase',
      (health as { authProvider?: string }).authProvider === 'supabase',
      JSON.stringify(health),
    );
    check(
      '/api/health mostra emailProvider=supabase',
      (health as { emailProvider?: string }).emailProvider === 'supabase',
      JSON.stringify(health),
    );
    const config = await fetch(`${BASE}/api/auth/supabase/config`).then((r) => r.json()) as {
      configured?: boolean;
      url?: string;
      anonKey?: string;
    };
    check('config do Supabase: configured=true', config.configured === true);
    check(
      'config do Supabase: devolve url + anon key',
      config.url === `http://127.0.0.1:${STUB_PORT}` && config.anonKey === 'anon-falsa-de-teste',
      JSON.stringify(config),
    );
    check(
      'config do Supabase: NÃO vaza a service role key',
      !JSON.stringify(config).includes('service-falsa-de-teste'),
    );

    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'sb.teste@exemplo.com', password: 'SenhaSb123' }),
    });
    check('registrar conta de teste', reg.status === 201, `status=${reg.status}`);

    const login = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'sb.teste@exemplo.com', password: 'SenhaSb123' }),
    });
    check(
      'login devolve step=code com authProvider=supabase',
      login.status === 200 &&
        login.body.step === 'code' &&
        login.body.authProvider === 'supabase',
      `status=${login.status} ${JSON.stringify(login.body)}`,
    );
    check(
      'login informa validade de 60 minutos (código do Supabase)',
      login.body.codeValidityMinutes === 60,
      JSON.stringify(login.body),
    );
    const authLines = server.log.split('\n').filter((l) => l.includes('[auth]'));
    check(
      'login NÃO tenta enviar OTP do app (sem SendGrid/SMTP)',
      !authLines.some((l) => l.includes('OTP enviado') || l.includes('Falha ao enviar OTP')),
      authLines.join(' | '),
    );

    const badToken = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: 'sb.teste@exemplo.com', supabaseToken: 'sb-token-invalido' }),
    });
    check(
      'token inválido do Supabase é recusado (400)',
      badToken.status === 400,
      `status=${badToken.status}`,
    );
    const wrongEmail = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: 'sb.teste@exemplo.com', supabaseToken: 'sb-token-outro-email' }),
    });
    check(
      'token de OUTRO e-mail é recusado (400)',
      wrongEmail.status === 400,
      `status=${wrongEmail.status}`,
    );
    const verify = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: 'sb.teste@exemplo.com', supabaseToken: 'sb-token-valido' }),
    });
    check(
      'token válido do Supabase entra (200 + sessão do app)',
      verify.status === 200 && typeof verify.body.token === 'string',
      `status=${verify.status} ${JSON.stringify(verify.body)}`,
    );
    const me = await req('/api/auth/me', {
      headers: { Authorization: `Bearer ${String(verify.body.token ?? '')}` },
    });
    check(
      'sessão do app funciona depois do login via Supabase',
      me.status === 200 && (me.body.user as { email?: string })?.email === 'sb.teste@exemplo.com',
      `status=${me.status}`,
    );

    const resend = await req('/api/auth/resend-code', {
      method: 'POST',
      body: JSON.stringify({ email: 'sb.teste@exemplo.com' }),
    });
    check(
      'reenvio com Supabase devolve authProvider sem enviar OTP do app',
      resend.status === 200 && resend.body.authProvider === 'supabase',
      `status=${resend.status} ${JSON.stringify(resend.body)}`,
    );

    const forgot = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: 'sb.teste@exemplo.com' }),
    });
    check(
      'esqueci a senha com Supabase devolve authProvider + validade 60',
      forgot.status === 200 &&
        forgot.body.authProvider === 'supabase' &&
        forgot.body.codeValidityMinutes === 60,
      `status=${forgot.status} ${JSON.stringify(forgot.body)}`,
    );
    const resetBad = await req('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: 'sb.teste@exemplo.com',
        supabaseToken: 'sb-token-invalido',
        password: 'NovaSenha123',
      }),
    });
    check(
      'redefinir com token inválido é recusado (400)',
      resetBad.status === 400,
      `status=${resetBad.status}`,
    );
    const reset = await req('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: 'sb.teste@exemplo.com',
        supabaseToken: 'sb-token-valido',
        password: 'NovaSenha123',
      }),
    });
    check(
      'redefinir com token válido do Supabase funciona',
      reset.status === 200,
      `status=${reset.status} ${JSON.stringify(reset.body)}`,
    );
    const loginNew = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'sb.teste@exemplo.com', password: 'NovaSenha123' }),
    });
    check(
      'login com a nova senha volta ao passo do código (Supabase)',
      loginNew.status === 200 && loginNew.body.authProvider === 'supabase',
      `status=${loginNew.status}`,
    );
    check(
      'log de falha não contém a service role key',
      !server.log.includes('service-falsa-de-teste'),
      'sem credencial no log',
    );
  } finally {
    await stopServer(server);
    await new Promise<void>((resolve) => stub.close(() => resolve()));
  }
}

await part1Unit();
await part2Live();

const failed = results.filter((r) => !r.ok);
console.log(`\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
