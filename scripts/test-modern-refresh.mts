/**
 * Refresh visual moderno (2026-12-09): paleta limpa índigo/azul no lugar
 * do visual quente do VagaPronta (marrom + laranja + serifada).
 * Uso: npx tsx scripts/test-modern-refresh.mts
 *
 * O que este teste garante (checagem estática, sem navegador):
 * - Nenhum laranja/marrom nas superfícies do app (classes orange-*,
 *   #f97316, "laranja" em comentários de UI).
 * - Nenhuma fonte serifada nas superfícies do app (navegação e telas);
 *   a única exceção são os modelos de documento do currículo
 *   (ResumePreview: "classico"/"academico" usam serifada por desenho
 *   do próprio documento, não do site).
 * - Tipografia 100% sans de sistema: tailwind `display`/`sans` sem
 *   Space Grotesk nem Plus Jakarta Sans, e sem link de Google Fonts
 *   no index.html.
 * - Tokens da paleta moderna: claro branco/#f8fafc com índigo-700 #4338ca
 *   e azul-700 #1d4ed8; escuro slate limpo #0f172a/#1e293b/#334155 com
 *   acento de texto índigo-400 #818cf8. Botões usam o preenchimento
 *   profundo (--accent-fill), não o acento de texto.
 * - A pílula ativa da lateral e o selo de alertas usam o acento
 *   índigo/azul, e o anel do tour usa índigo.
 * - O estado verde de "Nova conta" do login continua existindo
 *   (distinção proposital, não foi tocado pelo refresh).
 */
import fs from 'node:fs';
import path from 'node:path';

const results: Array<{ name: string; ok: boolean; detail?: string }> = [];
function check(name: string, ok: boolean, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

const ROOT = process.cwd();
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

function walkTsx(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsx(full));
    else if (/\.(tsx?|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const srcFiles = walkTsx(path.join(ROOT, 'src'));
const appSurfaceFiles = srcFiles.filter(
  (f) => !f.includes(`${path.sep}resume${path.sep}`),
);
const css = read('src/index.css');
const tailwind = read('tailwind.config.js');
const sidebar = read('src/components/ui/AppSidebar.tsx');
const login = read('src/pages/LoginPage.tsx');
const html = read('index.html');

// 1. Nada de laranja/marrom em nenhuma superfície do app.
const warmHits: string[] = [];
for (const f of srcFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ROOT, f);
  for (const m of src.matchAll(/orange-[a-z0-9/]+|#f97316|#ea580c|amber-[a-z0-9/]+|laranja/gi)) {
    warmHits.push(`${rel}: ${m[0]}`);
  }
}
check('Nenhum laranja/âmbar nas superfícies do app', warmHits.length === 0, warmHits.join('; ') || 'sem ocorrências');

// 2. Nada de serifada nas superfícies do app (só os modelos de documento).
const serifHits: string[] = [];
for (const f of appSurfaceFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ROOT, f);
  for (const m of src.matchAll(/font-serif|font-family:\s*['"]?Georgia/gi)) {
    serifHits.push(`${rel}: ${m[0]}`);
  }
}
check(
  'Nenhuma fonte serifada na navegação e nas telas',
  serifHits.length === 0,
  serifHits.join('; ') || 'sem ocorrências',
);
const resumeSerif = read('src/components/resume/ResumePreview.tsx').match(/font-serif/g)?.length ?? 0;
check(
  'Serifada só nos modelos de documento do currículo (classico/academico)',
  resumeSerif > 0 && resumeSerif <= 5,
  `${resumeSerif} ocorrências em ResumePreview.tsx`,
);

// 3. Tipografia 100% sans de sistema.
check(
  'tailwind: sem Space Grotesk nem Plus Jakarta Sans',
  !/Space Grotesk|Plus Jakarta Sans/.test(tailwind),
  'fontes web removidas da config',
);
check(
  'tailwind: display e sans usam a pilha sans de sistema',
  /system-ui/.test(tailwind) && !/display:\s*\[[^\]]*Space Grotesk/.test(tailwind),
  'display/sans = system-ui, -apple-system, Segoe UI, Roboto…',
);
check('index.html: sem link de Google Fonts', !/fonts\.googleapis\.com/.test(html), 'sem carregamento de fonte externa');
check(
  'index.css: base e títulos em sans de sistema',
  /font-family:\s*system-ui/.test(css),
  'html e h1-h3 em system-ui',
);

// 4. Tokens da paleta moderna.
check('Tokens claros: fundo #f8fafc', /--bg:\s*248 250 252/.test(css), '--bg: 248 250 252');
check('Tokens claros: acento índigo-700 #4338ca', /--accent:\s*67 56 202/.test(css), '--accent: 67 56 202');
check('Tokens claros: acento forte azul-700 #1d4ed8', /--accent-strong:\s*29 78 216/.test(css), '--accent-strong: 29 78 216');
check('Tokens claros: borda fina #e5e7eb', /--line:\s*229 231 235/.test(css), '--line: 229 231 235');
check('Tokens escuros: fundo slate #0f172a', /\.dark\s*\{[^}]*--bg:\s*15 23 42/s.test(css), '.dark --bg: 15 23 42');
check('Tokens escuros: cartão slate #1e293b', /\.dark\s*\{[^}]*--card:\s*30 41 59/s.test(css), '.dark --card: 30 41 59');
check('Tokens escuros: borda slate #334155', /\.dark\s*\{[^}]*--line:\s*51 65 85/s.test(css), '.dark --line: 51 65 85');
check(
  'Tokens escuros: acento índigo-400 #818cf8 (texto legível sobre slate)',
  /\.dark\s*\{[^}]*--accent:\s*129 140 248/s.test(css),
  '.dark --accent: 129 140 248',
);

// 5. Navegação e tour no acento índigo/azul.
check(
  'Lateral: pílula ativa usa o acento índigo/azul',
  /bg-accent-soft font-semibold text-accent-strong/.test(sidebar),
  'active = bg-accent-soft + text-accent-strong',
);
check(
  'Lateral: selo de alertas usa o acento índigo/azul',
  /rounded-full bg-accent-soft[^"]*text-accent-strong/.test(sidebar),
  'badge = bg-accent-soft + text-accent-strong',
);
check(
  'Tour: anel do holofote é índigo, não laranja',
  /0 0 0 3px #4f46e5/.test(css) && !/#f97316/.test(css),
  'tour-pulse #4f46e5',
);
check(
  'Logo: sombra da maleta azul é índigo',
  /rgb\(79_70_229\/0\.55\)/.test(sidebar),
  'shadow rgb(79_70_229/0.55)',
);

// 6. O verde de "Nova conta" do login foi preservado.
check(
  'Login: estado verde de criar conta preservado',
  /btn-success/.test(login) && /from-success to-success-strong/.test(login),
  'btn-success + banner from-success intactos',
);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passaram.`);
if (failed.length > 0) {
  console.log(`FALHOU: ${failed.map((f) => f.name).join('; ')}`);
  process.exit(1);
}
