/**
 * Teste do envio de e-mail pela API HTTPS do SendGrid.
 * Uso: npx tsx scripts/test-sendgrid.mts
 *
 * Contexto: no Render gratuito a saída SMTP está bloqueada — TODAS as
 * tentativas de OTP falharam com "Connection timeout" na porta 587 e,
 * depois do fallback, também na 465 (15:45 BRT de 2026-12-08, zero
 * envios com sucesso em 4 horas). HTTPS (443) não é bloqueado, então o
 * envio agora vai pela API do SendGrid quando SENDGRID_API_KEY está
 * configurada; sem a chave, o SMTP continua como fallback local.
 *
 * Parte 1 (unidade, fetch mockado): formato da requisição ao SendGrid
 * (URL, Bearer, remetente, destinatário, assunto, texto + HTML),
 * 202 aceita, 401 recusa, remetente ausente recusa, e a escolha do
 * provedor (getEmailProvider).
 * Parte 2 (ao vivo): servidor com SENDGRID_API_KEY (falsa) e SMTP
 * morto — o login deve tentar o SendGrid (o log mostra "(SendGrid)")
 * e NÃO tentar nenhuma porta SMTP, falhando com 500 sem fingir que
 * enviou. Nenhum e-mail de verdade é enviado (chave falsa, fetch
 * mockado na parte 1; na parte 2 a chamada real ao SendGrid é
 * recusada/falha antes de qualquer envio).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import {
  getEmailProvider,
  isEmailConfigured,
  sendViaSendGrid,
} from '../server/auth.js';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 3107;
const BASE = `http://127.0.0.1:${PORT}`;

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

interface CapturedCall {
  url: string;
  auth?: string;
  contentType?: string;
  body: Record<string, unknown>;
}

function fakeFetch(status: number) {
  const calls: CapturedCall[] = [];
  const fn = (async (url: string, init: Record<string, unknown>) => {
    const headers = (init.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      auth: headers.Authorization,
      contentType: headers['Content-Type'],
      body: JSON.parse(String(init.body)),
    });
    return { ok: status >= 200 && status < 300, status };
  }) as unknown as typeof fetch;
  return { fn, calls };
}

async function part1Unit(): Promise<void> {
  console.log('\n=== Parte 1: requisição ao SendGrid (fetch mockado) ===');
  const env = {
    SENDGRID_API_KEY: 'SG.chave-falsa-de-teste',
    SMTP_FROM: 'guibroggio@gmail.com',
    SMTP_USER: 'guibroggio@gmail.com',
  };
  const mail = {
    to: 'mae.teste@exemplo.com',
    subject: 'VagaCerta — seu código de login',
    text: 'Seu código é: 123456',
    html: '<p>Seu código é: <b>123456</b></p>',
  };

  const ok202 = fakeFetch(202);
  await sendViaSendGrid(mail, env, ok202.fn);
  const call = ok202.calls[0];
  check(
    'POST para api.sendgrid.com/v3/mail/send',
    call?.url === 'https://api.sendgrid.com/v3/mail/send',
    call?.url,
  );
  check(
    'Authorization Bearer com a chave (sem vazar no log)',
    call?.auth === 'Bearer SG.chave-falsa-de-teste',
  );
  check('Content-Type JSON', call?.contentType === 'application/json');
  const personalizations = call?.body.personalizations as Array<{
    to: Array<{ email: string }>;
  }>;
  check(
    'destinatário certo',
    personalizations?.[0]?.to?.[0]?.email === 'mae.teste@exemplo.com',
    JSON.stringify(call?.body.personalizations),
  );
  check(
    'remetente é o SMTP_FROM verificado',
    (call?.body.from as { email?: string })?.email === 'guibroggio@gmail.com',
    JSON.stringify(call?.body.from),
  );
  check('assunto certo', call?.body.subject === mail.subject);
  const content = call?.body.content as Array<{ type: string; value: string }>;
  check(
    'conteúdo texto + HTML',
    content?.some((c) => c.type === 'text/plain' && c.value === mail.text) &&
      content?.some((c) => c.type === 'text/html' && c.value === mail.html),
    JSON.stringify(content),
  );
  check(
    'corpo da requisição não contém a chave fora do header',
    JSON.stringify(call?.body).includes('SG.chave-falsa-de-teste') === false,
  );

  const err401 = fakeFetch(401);
  let threw401 = '';
  try {
    await sendViaSendGrid(mail, env, err401.fn);
  } catch (err) {
    threw401 = err instanceof Error ? err.message : String(err);
  }
  check(
    '401 (chave inválida) recusa com erro claro',
    threw401.includes('HTTP 401'),
    threw401,
  );

  let threwNoFrom = '';
  try {
    await sendViaSendGrid(mail, { SENDGRID_API_KEY: 'SG.x' }, fakeFetch(202).fn);
  } catch (err) {
    threwNoFrom = err instanceof Error ? err.message : String(err);
  }
  check(
    'sem remetente (SMTP_FROM/SMTP_USER) recusa antes de chamar a API',
    threwNoFrom.includes('SMTP_FROM'),
    threwNoFrom,
  );

  check(
    'getEmailProvider: com chave → sendgrid',
    getEmailProvider({ SENDGRID_API_KEY: 'SG.x' }) === 'sendgrid',
  );
  check(
    'getEmailProvider: sem chave, com SMTP → smtp',
    getEmailProvider({ SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'a@b.c', SMTP_PASS: 'x' }) === 'smtp',
  );
  check('getEmailProvider: sem nada → none', getEmailProvider({}) === 'none');
  check(
    'isEmailConfigured: chave do SendGrid basta (sem SMTP)',
    isEmailConfigured({ SENDGRID_API_KEY: 'SG.x' }),
  );
  check('isEmailConfigured: sem nada é falso', !isEmailConfigured({}));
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
  console.log('\n=== Parte 2: ao vivo — SendGrid primeiro, sem SMTP ===');
  const dbPath = '/tmp/vagacerta-test-sendgrid.db';
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(dbPath + suffix);
    } catch {
      // não existia
    }
  }
  // Chave falsa do SendGrid + SMTP morto: o login tem que ir pelo
  // SendGrid (a chamada real é recusada) e NÃO tentar porta SMTP
  // nenhuma — o log prova o caminho tomado.
  const server = startServer({
    SQLITE_PATH: dbPath,
    AUTH_SECRET: 'segredo-de-teste-sendgrid',
    NODE_ENV: 'production',
    SENDGRID_API_KEY: 'SG.chave-falsa-de-teste-ao-vivo',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: 'teste@vagacerta.local',
    SMTP_PASS: 'senha-de-teste',
    SMTP_FROM: 'teste@vagacerta.local',
  });
  try {
    check('servidor com SendGrid sobe', await waitHealth());
    const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
    check(
      '/api/health mostra emailProvider=sendgrid',
      (health as { emailProvider?: string }).emailProvider === 'sendgrid',
      JSON.stringify(health),
    );
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'sg.teste@exemplo.com', password: 'SenhaSg123' }),
    });
    check('registrar conta de teste', reg.status === 201);
    const login = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'sg.teste@exemplo.com', password: 'SenhaSg123' }),
    });
    check(
      'login com SendGrid recusado falha (500), não finge que enviou',
      login.status >= 500,
      `status=${login.status} ${JSON.stringify(login.body)}`,
    );
    const authLines = server.log.split('\n').filter((l) => l.includes('[auth]'));
    check(
      'log mostra a tentativa pelo SendGrid',
      authLines.some((l) => l.includes('(SendGrid)')),
      authLines.join(' | '),
    );
    check(
      'log NÃO mostra tentativa em porta SMTP (SMTP não é tentado com chave)',
      !authLines.some((l) => l.includes('(porta ')),
      authLines.join(' | '),
    );
    check(
      'log de falha não contém a chave do SendGrid',
      !server.log.includes('SG.chave-falsa-de-teste-ao-vivo'),
      'sem credencial no log',
    );
  } finally {
    await stopServer(server);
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
