/**
 * Teste de ponta a ponta do login com código por e-mail + banco de dados.
 * Uso: npx tsx scripts/test-auth.mts
 *
 * Fase 1 (sempre): servidor com SQLite temporário, sem SMTP — o código OTP
 * é lido do log do servidor (modo dev, como documentado no README).
 * Testa: registro, login genérico, recusa sem SMTP, código errado, código
 * certo, sessão, isolamento entre duas contas (403), painel do dono,
 * recuperação genérica e código expirado.
 *
 * Fase 2 (se houver rede para o Ethereal): repete login+verificação com
 * SMTP real de teste (nodemailer.createTestAccount) e lê o código do
 * e-mail recebido na caixa do Ethereal — prova o envio de verdade.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const PORT = 3101;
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
  waitForLog: (re: RegExp, timeoutMs?: number) => Promise<RegExpMatchArray | null>;
}

function startServer(env: Record<string, string>): ServerHandle {
  const proc = spawn('npx', ['tsx', 'server/index.ts'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const handle: ServerHandle = {
    proc,
    log: '',
    waitForLog: async (re, timeoutMs = 15000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const m = handle.log.match(re);
        if (m) return m;
        await new Promise((r) => setTimeout(r, 200));
      }
      return null;
    },
  };
  proc.stdout?.on('data', (d: Buffer) => {
    handle.log += d.toString();
  });
  proc.stderr?.on('data', (d: Buffer) => {
    handle.log += d.toString();
  });
  return handle;
}

async function stopServer(handle: ServerHandle): Promise<void> {
  // Mata o grupo inteiro (npx + node filho), senão o servidor fica órfão.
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

function freshDbPath(tag: string): string {
  const p = `/tmp/vagacerta-test-${tag}.db`;
  for (const suffix of ['', '-wal', '-shm']) {
    try {
      fs.unlinkSync(p + suffix);
    } catch {
      // não existia
    }
  }
  return p;
}

const EMAIL_A = 'alice.teste@exemplo.com';
const EMAIL_B = 'bruno.teste@exemplo.com';

async function phase1(): Promise<void> {
  console.log('\n=== Fase 1: SQLite + modo dev (código no log do servidor) ===');
  const dbPath = freshDbPath('fase1');
  const server = startServer({
    SQLITE_PATH: dbPath,
    AUTH_SECRET: 'segredo-de-teste-fase1',
    NODE_ENV: 'development',
  });
  try {
    check('servidor sobe e /api/health responde', await waitHealth());

    // Registro: primeira conta vira dona/admin.
    const regA = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A, password: 'SenhaForte123' }),
    });
    check('registrar conta A', regA.status === 201, JSON.stringify(regA.body));
    const userA = regA.body.user as { id: string; isAdmin: boolean };
    check('primeira conta é dona/admin', userA?.isAdmin === true);

    const regB = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_B, password: 'OutraSenha456' }),
    });
    check('registrar conta B', regB.status === 201);
    const userB = regB.body.user as { id: string; isAdmin: boolean };
    check('segunda conta não é admin', userB?.isAdmin === false);

    const dup = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A, password: 'SenhaForte123' }),
    });
    check('e-mail duplicado é recusado (409)', dup.status === 409);

    // Senha errada continua genérica; e-mail sem conta sinaliza
    // ACCOUNT_NOT_FOUND para a tela direcionar para criar a conta.
    const wrongPass = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A, password: 'errada123' }),
    });
    const noUser = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'ninguem@exemplo.com', password: 'errada123' }),
    });
    check(
      'login com senha errada dá 401 genérico (sem código)',
      wrongPass.status === 401 &&
        String(wrongPass.body.error ?? '') === 'E-mail ou senha incorretos.' &&
        !wrongPass.body.code,
      JSON.stringify(wrongPass.body),
    );
    check(
      'login com e-mail sem conta dá 404 ACCOUNT_NOT_FOUND',
      noUser.status === 404 && noUser.body.code === 'ACCOUNT_NOT_FOUND',
      JSON.stringify(noUser.body),
    );

    // Sem SMTP: envio recusado com erro claro, mas o código fica no log (dev).
    const loginA = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A, password: 'SenhaForte123' }),
    });
    check(
      'login sem SMTP configurado é recusado com EMAIL_NOT_CONFIGURED',
      loginA.status === 503 && loginA.body.code === 'EMAIL_NOT_CONFIGURED',
      JSON.stringify(loginA.body),
    );
    const codeMatch = await server.waitForLog(
      new RegExp(`Código OTP para ${EMAIL_A.replace('.', '\\.')} \\(login\\): (\\d{6})`),
    );
    check('código OTP aparece no log do servidor (modo dev)', Boolean(codeMatch));
    const codeA = codeMatch?.[1] ?? '';

    const wrongCode = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A, code: '000000' }),
    });
    check('código errado é recusado', wrongCode.status === 400);

    const verifyA = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A, code: codeA }),
    });
    check('código certo entra e devolve token', verifyA.status === 200 && typeof verifyA.body.token === 'string');
    const tokenA = verifyA.body.token as string;

    const reuse = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A, code: codeA }),
    });
    check('código usado uma vez não vale de novo', reuse.status === 400);

    const meA = await req('/api/auth/me', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    check(
      'sessão válida em /api/auth/me',
      meA.status === 200 &&
        (meA.body.user as { email?: string })?.email === EMAIL_A,
    );

    // Dados da conta A.
    const putA = await req('/api/user/data', {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        resume: {
          contact: { fullName: 'Alice Teste' },
          content: { summary: 'Currículo da Alice', experiences: [] },
        },
        adaptedResumes: [{ id: 'adp-1', title: 'Adaptação Alice' }],
        coverLetters: [],
        applications: [{ id: 'app-1', company: 'Empresa A' }],
      }),
    });
    check('salvar dados da conta A', putA.status === 200);

    const getA = await req('/api/user/data', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    check(
      'conta A lê os próprios dados',
      getA.status === 200 &&
        (getA.body.resume as { contact?: { fullName?: string } })?.contact?.fullName ===
          'Alice Teste',
    );

    // Conta B: login + isolamento.
    await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_B, password: 'OutraSenha456' }),
    });
    const codeBMatch = await server.waitForLog(
      new RegExp(`Código OTP para ${EMAIL_B.replace('.', '\\.')} \\(login\\): (\\d{6})`),
    );
    const codeB = codeBMatch?.[1] ?? '';
    const verifyB = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_B, code: codeB }),
    });
    check('conta B entra com o próprio código', verifyB.status === 200);
    const tokenB = verifyB.body.token as string;

    const getB = await req('/api/user/data', {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    check(
      'conta B NÃO vê nada da conta A (dados vazios)',
      getB.status === 200 &&
        Array.isArray(getB.body.applications) &&
        (getB.body.applications as unknown[]).length === 0 &&
        JSON.stringify(getB.body.resume) !== JSON.stringify(getA.body.resume),
    );

    const cross = await req(`/api/user/data/${userA.id}`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    check('tentar ler dado de outro usuário dá 403', cross.status === 403);

    // Painel do dono.
    const adminAsB = await req('/api/admin/users', {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    check('conta comum não acessa o painel do dono (403)', adminAsB.status === 403);

    const adminAsA = await req('/api/admin/users', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const adminText = JSON.stringify(adminAsA.body);
    check(
      'dona vê A e B no painel, sem hash de senha nem OTP',
      adminAsA.status === 200 &&
        adminText.includes(EMAIL_A) &&
        adminText.includes(EMAIL_B) &&
        !adminText.includes('password_hash') &&
        !adminText.includes('code_hash'),
      `usuários: ${(adminAsA.body.users as unknown[] | undefined)?.length ?? 0}`,
    );
    const stats = await req('/api/admin/stats', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    check(
      'totais do painel (2 usuários, 2 logins recentes)',
      stats.status === 200 &&
        (stats.body.totalUsers as number) === 2 &&
        (stats.body.loginsLast7Days as number) === 2,
      JSON.stringify(stats.body),
    );

    // Recuperação: e-mail sem conta sinaliza ACCOUNT_NOT_FOUND (mesmo
    // sinal do login); e-mail com conta continua com resposta genérica.
    const forgotGhost = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: 'fantasma@exemplo.com' }),
    });
    check(
      'recuperação de e-mail sem conta dá 404 ACCOUNT_NOT_FOUND',
      forgotGhost.status === 404 &&
        forgotGhost.body.code === 'ACCOUNT_NOT_FOUND',
      JSON.stringify(forgotGhost.body),
    );
    const forgotReal = await req('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A }),
    });
    check(
      'recuperação de e-mail com conta responde genérico (200)',
      forgotReal.status === 200 &&
        String(forgotReal.body.message ?? '').includes('Se houver uma conta'),
      JSON.stringify(forgotReal.body),
    );

    // Código expirado: insere OTP vencido direto no banco e tenta usar.
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath);
    const past = new Date(Date.now() - 60_000).toISOString();
    const codeHash = crypto.createHash('sha256').update('123456').digest('hex');
    db.prepare(
      "INSERT INTO otps (id, user_id, purpose, code_hash, expires_at, attempts, used, created_at) VALUES ('otp-teste-expirado', ?, 'login', ?, ?, 0, 0, ?)",
    ).run(userA.id, codeHash, past, new Date().toISOString());
    db.close();
    const expired = await req('/api/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email: EMAIL_A, code: '123456' }),
    });
    check('código expirado é recusado', expired.status === 400);

    // Logout invalida a sessão.
    const logout = await req('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({}),
    });
    const meAfterLogout = await req('/api/auth/me', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    check(
      'logout invalida o token',
      logout.status === 200 && meAfterLogout.status === 401,
    );
  } finally {
    await stopServer(server);
  }
}

async function phase2Ethereal(): Promise<void> {
  console.log('\n=== Fase 2: SMTP real (servidor SMTP local de teste) ===');
  // O Ethereal (api.nodemailer.com) não é alcançável desta VM (TLS
  // bloqueado pelo proxy), então o envio real é provado contra um
  // servidor SMTP mínimo rodando localmente: o nodemailer entrega a
  // mensagem por SMTP de verdade e o código é lido da mensagem recebida.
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
        } else if (upper.startsWith('RSET') || upper.startsWith('NOOP')) {
          socket.write('250 OK\r\n');
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });
  await new Promise<void>((resolve) => smtp.listen(2525, '127.0.0.1', resolve));

  const dbPath = freshDbPath('fase2');
  const server = startServer({
    SQLITE_PATH: dbPath,
    AUTH_SECRET: 'segredo-de-teste-fase2',
    NODE_ENV: 'production',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: '2525',
    SMTP_SECURE: 'false',
    SMTP_USER: 'teste@vagacerta.local',
    SMTP_PASS: 'senha-de-teste',
    SMTP_FROM: 'teste@vagacerta.local',
  });
  try {
    check('servidor com SMTP sobe', await waitHealth());
    const email = 'smtp.teste@exemplo.com';
    const reg = await req('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'SenhaSmtp123' }),
    });
    check('registrar conta no SMTP real', reg.status === 201);
    const login = await req('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'SenhaSmtp123' }),
    });
    check('login com SMTP envia o código (sem erro 503)', login.status === 200, JSON.stringify(login.body));

    // O corpo vem em quoted-printable (ex.: "c=C3=B3digo") — decodifica
    // antes de procurar o código no texto do e-mail.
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
    check('código chegou por SMTP de verdade (mensagem capturada)', Boolean(code));
    if (code) {
      const verify = await req('/api/auth/verify-code', {
        method: 'POST',
        body: JSON.stringify({ email, code }),
      });
      check('código entregue por SMTP entra na conta', verify.status === 200);
    }
  } finally {
    await stopServer(server);
    smtp.close();
  }

  // Tentativa opcional com Ethereal (só informativa: esta VM bloqueia o TLS).
  try {
    const nodemailer = (await import('nodemailer')).default;
    await nodemailer.createTestAccount();
    console.log('INFO  Ethereal alcançável (não usado: o teste local já provou o envio).');
  } catch {
    console.log('INFO  Ethereal indisponível nesta VM (TLS bloqueado) — envio real já provado pelo SMTP local.');
  }
}

await phase1();
await phase2Ethereal();

const failed = results.filter((r) => !r.ok);
console.log(`\nResultado: ${results.length - failed.length}/${results.length} testes passaram.`);
if (failed.length > 0) {
  console.log('Falhas:', failed.map((f) => f.name).join(' | '));
  process.exit(1);
}
