/**
 * Testes das correções de segurança (H1, H2, H3, M1, M2, M5).
 * Uso: npx tsx scripts/test-security.mts
 *
 * Parte 1 (unidade, sem rede externa além de DNS): assertSafePublicUrl
 * rejeita localhost / IP privado / protocolo não-http.
 * Parte 2 (e2e): servidor com SQLite temporário, sem SMTP e sem chave
 * Gemini no servidor — testa rotas de IA exigindo login, busca de vagas
 * anônima sem usar chave do servidor, rate limit de esqueci-senha /
 * verify-code / reset-password, cabeçalhos de segurança, CORS restrito,
 * SSRF por redirecionamento (via httpbin.org; SKIP sem internet) e
 * recusa do login com Google sem AUTH_SECRET.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import {
  assertSafePublicUrl,
  fetchSafePublicUrl,
} from '../server/safeFetch.js';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
function skip(name: string, detail = '') {
  console.log(`SKIP  ${name}${detail ? ` — ${detail}` : ''}`);
}

// ---------------------------------------------------------------------------
// Parte 1: unidade — validação de URL pública
// ---------------------------------------------------------------------------
async function rejects(promise: Promise<unknown>): Promise<boolean> {
  try {
    await promise;
    return false;
  } catch {
    return true;
  }
}

check(
  'assertSafePublicUrl rejeita http://127.0.0.1/',
  await rejects(assertSafePublicUrl('http://127.0.0.1:9/secreto')),
);
check(
  'assertSafePublicUrl rejeita http://169.254.169.254/ (metadata)',
  await rejects(assertSafePublicUrl('http://169.254.169.254/latest/meta-data/')),
);
check(
  'assertSafePublicUrl rejeita http://[::1]/',
  await rejects(assertSafePublicUrl('http://[::1]/')),
);
check(
  'assertSafePublicUrl rejeita http://[::ffff:127.0.0.1]/',
  await rejects(assertSafePublicUrl('http://[::ffff:127.0.0.1]/')),
);
check(
  'assertSafePublicUrl rejeita http://[::ffff:169.254.169.254]/',
  await rejects(assertSafePublicUrl('http://[::ffff:169.254.169.254]/')),
);
check(
  'assertSafePublicUrl rejeita http://localhost/',
  await rejects(assertSafePublicUrl('http://localhost:3001/api/health')),
);
check(
  'assertSafePublicUrl rejeita ftp://',
  await rejects(assertSafePublicUrl('ftp://example.com/x')),
);
try {
  const ok = await assertSafePublicUrl('https://example.com/vaga/1');
  check('assertSafePublicUrl aceita https://example.com/', ok.hostname === 'example.com');
} catch (err) {
  skip('assertSafePublicUrl aceita https://example.com/', `sem DNS/rede: ${err}`);
}

// fetchSafePublicUrl direto contra um redirecionamento local não é
// testável aqui (a URL inicial 127.0.0.1 já é rejeitada por desenho);
// o caso real é testado no e2e via httpbin.org.
void fetchSafePublicUrl;

// ---------------------------------------------------------------------------
// Parte 2: e2e no servidor
// ---------------------------------------------------------------------------
const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 3103;
const BASE = `http://127.0.0.1:${PORT}`;

async function req(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: Record<string, unknown>; headers: Headers }> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, body, headers: res.headers };
}

async function waitHealth(base: string, timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return true;
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function startServer(
  port: number,
  dbPath: string,
  env: Record<string, string>,
): { proc: ChildProcess; logRef: { text: string } } {
  const proc = spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), SQLITE_PATH: dbPath, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const logRef = { text: '' };
  proc.stdout?.on('data', (d: Buffer) => {
    logRef.text += d.toString();
  });
  proc.stderr?.on('data', (d: Buffer) => {
    logRef.text += d.toString();
  });
  return { proc, logRef };
}

async function stopServer(proc: ChildProcess): Promise<void> {
  try {
    if (proc.pid) process.kill(-proc.pid, 'SIGTERM');
  } catch {
    proc.kill('SIGTERM');
  }
  await new Promise((r) => setTimeout(r, 800));
  try {
    if (proc.pid) process.kill(-proc.pid, 'SIGKILL');
  } catch {
    // já morreu
  }
}

const EMAIL_A = 'alice.sec@exemplo.com';
const EMAIL_B = 'bruno.sec@exemplo.com';

async function loginViaDevOtp(
  email: string,
  password: string,
  logRef: { text: string },
): Promise<string> {
  await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  let code = '';
  for (let i = 0; i < 30 && !code; i++) {
    const m = logRef.text.match(
      new RegExp(`Código OTP para ${email.replace('.', '\\.')} \\(login\\): (\\d{6})`),
    );
    if (m) code = m[1];
    else await new Promise((r) => setTimeout(r, 500));
  }
  const verify = await req('/api/auth/verify-code', {
    method: 'POST',
    body: JSON.stringify({ email, code }),
  });
  return verify.body.token as string;
}

function cleanDb(dbPath: string) {
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbPath + suffix);
    } catch {
      // não existia
    }
  }
}

const dbPath = '/tmp/vagacerta-test-security.db';
cleanDb(dbPath);
const { proc, logRef } = startServer(PORT, dbPath, {
  AUTH_SECRET: 'segredo-de-teste-seguranca-1234567890',
  NODE_ENV: 'development',
});

let failures = 0;
try {
  check('servidor sobe e /api/health responde', await waitHealth(BASE));

  // M1 — cabeçalhos de segurança.
  const health = await req('/api/health');
  const csp = health.headers.get('content-security-policy') ?? '';
  check('CSP presente com frame-ancestors self', csp.includes("frame-ancestors 'self'"), csp.slice(0, 120));
  check(
    'X-Content-Type-Options: nosniff',
    health.headers.get('x-content-type-options') === 'nosniff',
  );
  check(
    'X-Frame-Options: SAMEORIGIN',
    health.headers.get('x-frame-options') === 'SAMEORIGIN',
  );

  // M2 — CORS restrito.
  const evil = await fetch(`${BASE}/api/health`, {
    headers: { Origin: 'https://evil.example.com' },
  });
  check(
    'origem desconhecida NÃO recebe Access-Control-Allow-Origin',
    evil.headers.get('access-control-allow-origin') !== 'https://evil.example.com',
    `status ${evil.status}`,
  );
  const ghPages = await fetch(`${BASE}/api/health`, {
    headers: { Origin: 'https://morgadoxss.github.io' },
  });
  check(
    'origem do preview GitHub Pages é permitida no CORS',
    ghPages.headers.get('access-control-allow-origin') === 'https://morgadoxss.github.io',
  );

  // Contas A e B.
  await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: EMAIL_A, password: 'SenhaForte123' }),
  });
  await req('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: EMAIL_B, password: 'OutraSenha456' }),
  });
  const tokenA = await loginViaDevOtp(EMAIL_A, 'SenhaForte123', logRef);
  const tokenB = await loginViaDevOtp(EMAIL_B, 'OutraSenha456', logRef);
  check('conta A entra (token válido)', Boolean(tokenA));
  check('conta B entra (token válido)', Boolean(tokenB));

  // H2 — rotas de IA sem login dão 401.
  const aiRoutes: Array<{ path: string; body: Record<string, unknown> }> = [
    { path: '/api/ai/test-key', body: {} },
    { path: '/api/ai/parse-resume', body: { rawText: 'x'.repeat(40) } },
    {
      path: '/api/ai/analyze-resume',
      body: { content: { summary: 'teste', experiences: [], skills: [] } },
    },
    {
      path: '/api/ai/adapt-resume',
      body: {
        content: { summary: 'teste', experiences: [], skills: [] },
        job: { title: 'Estágio em TI' },
      },
    },
    { path: '/api/ai/improve-section', body: { section: 'summary', text: 'teste' } },
    {
      path: '/api/ai/generate-letter',
      body: {
        content: { summary: 'teste', experiences: [], skills: [] },
        job: { title: 'Estágio em TI' },
      },
    },
  ];
  for (const route of aiRoutes) {
    const r = await req(route.path, { method: 'POST', body: JSON.stringify(route.body) });
    check(`H2 sem login ${route.path} → 401`, r.status === 401, `status ${r.status}`);
  }

  // H2 — com login, a adaptação continua funcionando (motor local, sem
  // chave do servidor configurada neste teste).
  const adapt = await req('/api/ai/adapt-resume', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      content: { summary: 'Auxiliar administrativo com experiência.', experiences: [], skills: ['Excel'] },
      job: { title: 'Estágio em TI', description: 'Suporte técnico.' },
    }),
  });
  check(
    'H2 com login adapt-resume funciona (motor local)',
    adapt.status === 200 && adapt.body.engine === 'local',
    `status ${adapt.status} engine ${String(adapt.body.engine ?? '')}`,
  );

  // H2 — busca de vagas anônima continua funcionando (portais, sem a
  // chave do servidor); só não usa a chave do servidor.
  const search = await req('/api/jobs/search', {
    method: 'POST',
    body: JSON.stringify({ query: 'estágio ti', location: 'Mogi das Cruzes' }),
  });
  check('H2 busca anônima continua 200', search.status === 200, `status ${search.status}`);

  // H3 — esqueci a senha: 5 primeiras passam, a 6ª dá 429.
  let forgot429 = false;
  for (let i = 0; i < 6; i++) {
    const r = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A }),
    });
    if (i < 5) {
      check(`H3 forgot-password tentativa ${i + 1} não é 429`, r.status !== 429, `status ${r.status}`);
    } else if (r.status === 429) {
      forgot429 = true;
    }
  }
  check('H3 forgot-password 6ª tentativa em 1h → 429', forgot429);

  // H3 — verify-code: 10 primeiras 400 (código errado), 11ª dá 429.
  let verify429 = false;
  for (let i = 0; i < 11; i++) {
    const r = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_B, code: '000000' }),
    });
    if (i === 10 && r.status === 429) verify429 = true;
  }
  check('H3 verify-code 11ª tentativa em 15min → 429', verify429);

  // H3 — reset-password: 10 primeiras 400, 11ª dá 429.
  let reset429 = false;
  for (let i = 0; i < 11; i++) {
    const r = await req('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_B, code: '000000', password: 'NovaSenha123' }),
    });
    if (i === 10 && r.status === 429) reset429 = true;
  }
  check('H3 reset-password 11ª tentativa em 15min → 429', reset429);

  // H1 — SSRF por redirecionamento: postman-echo redireciona de verdade
  // para o URL pedido (302 para 127.0.0.1). O servidor tem que bloquear
  // o destino privado; um redirecionamento para URL pública tem que passar.
  let echoOk = false;
  try {
    const probe = await fetch('https://postman-echo.com/status/200', {
      signal: AbortSignal.timeout(8000),
    });
    echoOk = probe.status === 200;
  } catch {
    echoOk = false;
  }
  if (echoOk) {
    const toPrivate = await req('/api/fetch-job-url', {
      method: 'POST',
      body: JSON.stringify({
        url: 'https://postman-echo.com/redirect-to?url=http%3A%2F%2F127.0.0.1%3A9%2F',
      }),
    });
    check(
      'H1 redirecionamento para 127.0.0.1 é bloqueado (422, validação)',
      toPrivate.status === 422 &&
        /privad|locais|interna/i.test(JSON.stringify(toPrivate.body)),
      `status ${toPrivate.status} ${JSON.stringify(toPrivate.body).slice(0, 140)}`,
    );
    const toOk = await req('/api/fetch-job-url', {
      method: 'POST',
      body: JSON.stringify({
        url: 'https://postman-echo.com/redirect-to?url=https%3A%2F%2Fhttpbin.org%2Fhtml',
      }),
    });
    check(
      'H1 redirecionamento para URL pública continua funcionando (200)',
      toOk.status === 200 &&
        typeof toOk.body.text === 'string' &&
        (toOk.body.text as string).length > 120,
      `status ${toOk.status} ${JSON.stringify(toOk.body).slice(0, 120)}`,
    );
  } else {
    skip('H1 redirecionamento para 127.0.0.1 é bloqueado', 'sem acesso ao postman-echo.com');
    skip('H1 redirecionamento para URL pública continua funcionando', 'sem acesso ao postman-echo.com');
  }

  // H1 — URL pública normal continua funcionando (via httpbin.org).
  let httpbinOk = false;
  try {
    const probe = await fetch('https://httpbin.org/status/200', { signal: AbortSignal.timeout(8000) });
    httpbinOk = probe.status === 200;
  } catch {
    httpbinOk = false;
  }
  if (httpbinOk) {
    const ok = await req('/api/fetch-job-url', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://httpbin.org/html' }),
    });
    check(
      'H1 URL pública normal continua funcionando (200)',
      ok.status === 200 && typeof ok.body.text === 'string' && (ok.body.text as string).length > 120,
      `status ${ok.status}`,
    );
  } else {
    skip('H1 URL pública normal continua funcionando', 'sem acesso ao httpbin.org');
  }
} finally {
  await stopServer(proc);
}

// M5 — login com Google sem AUTH_SECRET é recusado (mesmo com as
// credenciais do Google configuradas); com AUTH_SECRET, redireciona.
const PORT2 = 3104;
const dbPath2 = '/tmp/vagacerta-test-security-m5.db';
cleanDb(dbPath2);
const s2 = startServer(PORT2, dbPath2, {
  NODE_ENV: 'development',
  GOOGLE_CLIENT_ID: 'id-falso.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'segredo-falso',
});
try {
  const base2 = `http://127.0.0.1:${PORT2}`;
  check('M5 servidor sem AUTH_SECRET sobe', await waitHealth(base2));
  const start = await fetch(`${base2}/api/auth/google/start`, { redirect: 'manual' });
  const bodyText = await start.text().catch(() => '');
  check(
    'M5 Google sem AUTH_SECRET → 503 pedindo AUTH_SECRET',
    start.status === 503 && bodyText.includes('AUTH_SECRET'),
    `status ${start.status} ${bodyText.slice(0, 100)}`,
  );
} finally {
  await stopServer(s2.proc);
}

const PORT3 = 3105;
const dbPath3 = '/tmp/vagacerta-test-security-m5b.db';
cleanDb(dbPath3);
const s3 = startServer(PORT3, dbPath3, {
  NODE_ENV: 'development',
  AUTH_SECRET: 'segredo-de-teste-seguranca-1234567890',
  GOOGLE_CLIENT_ID: 'id-falso.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'segredo-falso',
});
try {
  const base3 = `http://127.0.0.1:${PORT3}`;
  check('M5 servidor com AUTH_SECRET sobe', await waitHealth(base3));
  const start = await fetch(`${base3}/api/auth/google/start`, { redirect: 'manual' });
  const location = start.headers.get('location') ?? '';
  check(
    'M5 Google com AUTH_SECRET redireciona ao Google (302)',
    (start.status === 302 || start.status === 303) &&
      location.startsWith('https://accounts.google.com/'),
    `status ${start.status} ${location.slice(0, 80)}`,
  );
} finally {
  await stopServer(s3.proc);
}

failures = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failures}/${results.length} testes passaram.`);
if (failures > 0) process.exit(1);
