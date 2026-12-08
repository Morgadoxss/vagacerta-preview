/**
 * Testes das 4 features novas (vagas salvas, alertas, etapa "Em análise",
 * login com Google sem credenciais configuradas).
 * Uso: npx tsx scripts/test-features.mts
 *
 * Parte 1 (unidade, sem rede): parseSalaryMin e jobMatchesAlert.
 * Parte 2 (e2e): servidor com SQLite temporário, sem SMTP e sem Google
 * configurado — testa config do Google (aviso honesto), salvas com
 * isolamento entre contas, alertas (CRUD + verificação sem spam) e a
 * etapa "em_analise" nas candidaturas.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import { jobMatchesAlert, parseSalaryMin } from '../server/jobsData.js';
import type { ExternalJob } from '../shared/types.js';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

// ---------------------------------------------------------------------------
// Parte 1: unidade
// ---------------------------------------------------------------------------
check('parseSalaryMin("R$ 2.000") = 2000', parseSalaryMin('R$ 2.000') === 2000);
check(
  'parseSalaryMin("R$ 2.000 – R$ 3.000") = 2000 (menor valor)',
  parseSalaryMin('R$ 2.000 – R$ 3.000') === 2000,
);
check('parseSalaryMin(undefined) = 0', parseSalaryMin(undefined) === 0);
check('parseSalaryMin("a combinar") = 0', parseSalaryMin('a combinar') === 0);

const fakeJob = (over: Partial<ExternalJob>): ExternalJob => ({
  id: 'job-1',
  source: 'gupy',
  sourceLabel: 'Gupy',
  title: 'Estágio em TI',
  company: 'Empresa X',
  location: 'Mogi das Cruzes, SP',
  workMode: 'Presencial',
  url: 'https://exemplo.com/vaga/1',
  description: 'Suporte técnico e atendimento ao usuário.',
  hasFullDescription: true,
  matchScore: 80,
  matchedKeywords: [],
  salary: 'R$ 2.000',
  ...over,
});

check(
  'alerta casa com termo do título + cidade',
  jobMatchesAlert(fakeJob({}), {
    query: 'estágio TI',
    location: 'Mogi das Cruzes',
    minSalary: 0,
  }),
);
check(
  'alerta não casa quando o termo não aparece',
  !jobMatchesAlert(fakeJob({}), {
    query: 'enfermeiro',
    location: '',
    minSalary: 0,
  }),
);
check(
  'alerta com salário mínimo exclui vaga abaixo do mínimo',
  !jobMatchesAlert(fakeJob({}), { query: 'estágio', location: '', minSalary: 2500 }),
);
check(
  'alerta com salário mínimo aceita vaga acima do mínimo',
  jobMatchesAlert(fakeJob({}), { query: 'estágio', location: '', minSalary: 1500 }),
);
check(
  'vaga remota vale para qualquer localidade',
  jobMatchesAlert(fakeJob({ workMode: 'Remoto', location: 'Brasil' }), {
    query: 'estágio',
    location: 'Mogi das Cruzes',
    minSalary: 0,
  }),
);

// ---------------------------------------------------------------------------
// Parte 2: e2e no servidor
// ---------------------------------------------------------------------------
const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 3102;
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

function startServer(env: Record<string, string>): ChildProcess {
  return spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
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

const EMAIL_A = 'alice.feat@exemplo.com';
const EMAIL_B = 'bruno.feat@exemplo.com';

async function loginViaDevOtp(
  email: string,
  password: string,
  logRef: { text: string },
): Promise<string> {
  await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  // O código aparece no log do servidor (modo dev, sem SMTP).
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

const dbPath = '/tmp/vagacerta-test-features.db';
for (const suffix of ['', '-wal', '-shm']) {
  try {
    fs.unlinkSync(dbPath + suffix);
  } catch {
    // não existia
  }
}
const logRef = { text: '' };
const proc = startServer({
  SQLITE_PATH: dbPath,
  AUTH_SECRET: 'segredo-de-teste-features',
  NODE_ENV: 'development',
});
proc.stdout?.on('data', (d: Buffer) => {
  logRef.text += d.toString();
});
proc.stderr?.on('data', (d: Buffer) => {
  logRef.text += d.toString();
});

try {
  check('servidor sobe e /api/health responde', await waitHealth());

  // Google sem credenciais: aviso honesto, sem falha silenciosa.
  const gConfig = await req('/api/auth/google/config');
  check(
    'Google não configurado → /api/auth/google/config diz configured=false',
    gConfig.status === 200 && gConfig.body.configured === false,
  );
  const gStart = await fetch(`${BASE}/api/auth/google/start`, {
    redirect: 'manual',
  });
  check(
    'Google sem credenciais → /api/auth/google/start recusa com 503',
    gStart.status === 503,
  );
  const gCallback = await fetch(
    `${BASE}/api/auth/google/callback?code=x&state=y`,
    { redirect: 'manual' },
  );
  const gLocation = gCallback.headers.get('location') ?? '';
  check(
    'callback sem state válido redireciona com erro no fragmento',
    (gCallback.status === 302 || gCallback.status === 303) &&
      gLocation.includes('#google_error='),
    gLocation,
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

  // Vagas salvas: sem token dá 401.
  const noAuth = await req('/api/user/saved-jobs');
  check('salvas sem token dão 401', noAuth.status === 401);

  const job = fakeJob({});
  const save = await req('/api/user/saved-jobs', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ job }),
  });
  check('salvar vaga da conta A (201)', save.status === 201, JSON.stringify(save.body));

  const listA = await req('/api/user/saved-jobs', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  check(
    'conta A lista 1 vaga salva',
    listA.status === 200 &&
      ((listA.body.savedJobs as unknown[]) ?? []).length === 1,
  );

  const listB = await req('/api/user/saved-jobs', {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  check(
    'conta B NÃO vê a vaga salva da conta A (lista vazia)',
    listB.status === 200 && ((listB.body.savedJobs as unknown[]) ?? []).length === 0,
  );

  const delB = await req(`/api/user/saved-jobs/${encodeURIComponent(job.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  const listA2 = await req('/api/user/saved-jobs', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  check(
    'conta B não consegue apagar a salva da conta A',
    delB.status === 200 &&
      ((listA2.body.savedJobs as unknown[]) ?? []).length === 1,
  );

  const delA = await req(`/api/user/saved-jobs/${encodeURIComponent(job.id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const listA3 = await req('/api/user/saved-jobs', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  check(
    'conta A remove a própria vaga salva',
    delA.status === 200 && ((listA3.body.savedJobs as unknown[]) ?? []).length === 0,
  );

  // Alertas: CRUD + isolamento + verificação.
  const badAlert = await req('/api/user/alerts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ query: 'x', location: '', minSalary: 0 }),
  });
  check('alerta com termo curto é recusado (400)', badAlert.status === 400);

  const created = await req('/api/user/alerts', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      query: 'estágio TI',
      location: 'Mogi das Cruzes',
      minSalary: 1500,
    }),
  });
  const alertId = (created.body.alert as { id?: string } | undefined)?.id ?? '';
  check('criar alerta da conta A (201)', created.status === 201 && Boolean(alertId));

  const alertsB = await req('/api/user/alerts', {
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  check(
    'conta B NÃO vê o alerta da conta A',
    alertsB.status === 200 && ((alertsB.body.alerts as unknown[]) ?? []).length === 0,
  );

  const toggle = await req(`/api/user/alerts/${encodeURIComponent(alertId)}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ active: false }),
  });
  check(
    'pausar alerta (active=false)',
    toggle.status === 200 &&
      (toggle.body.alert as { active?: boolean } | undefined)?.active === false,
  );

  // Sem alertas ativos: a verificação não envia nada e não quebra.
  const checkNone = await req('/api/user/alerts/check', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  check(
    'verificar sem alertas ativos → checked=0, sent=0',
    checkNone.status === 200 &&
      (checkNone.body.checked as number) === 0 &&
      (checkNone.body.sent as number) === 0,
    JSON.stringify(checkNone.body),
  );

  // Gatilho de agendador sem token configurado → 503 honesto.
  const cronNoToken = await req('/api/alerts/run', { method: 'POST' });
  check(
    'gatilho /api/alerts/run sem ALERTS_CHECK_TOKEN → 503',
    cronNoToken.status === 503,
  );

  // Etapa "Em análise" nas candidaturas (via dados da conta).
  const putApp = await req('/api/user/data', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      applications: [
        {
          id: 'app-feat-1',
          company: 'Empresa X',
          role: 'Estágio em TI',
          status: 'em_analise',
          notes: 'Aguardando retorno do RH.',
        },
      ],
    }),
  });
  const getApp = await req('/api/user/data', {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const apps = (getApp.body.applications as Array<{ status?: string }>) ?? [];
  check(
    'candidatura com etapa "em_analise" é salva e lida',
    putApp.status === 200 &&
      apps.length === 1 &&
      apps[0]?.status === 'em_analise',
  );

  // Admin: só a dona verifica alertas de todos.
  const adminAsB = await req('/api/admin/alerts/check', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  check('conta comum não verifica alertas de todos (403)', adminAsB.status === 403);
} finally {
  await stopServer(proc);
}

const failed = results.filter((r) => !r.ok);
console.log(`\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
