/**
 * Azul forte da interface (2026-12-10): o azul de destaque estava apagado
 * demais — o botão "Analisar" do cartão ATS parecia desabilitado. A causa
 * era dupla: no escuro o .btn-soft era preenchimento índigo-900 com texto
 * índigo-400, e o .btn-primary era um gradiente lavanda claro.
 * Uso: npx tsx scripts/test-accent-strong.mts
 *
 * O que este teste garante (checagem estática, sem navegador):
 * - Tokens fortes nos dois modos: claro índigo-700 #4338ca / azul-700
 *   #1d4ed8; escuro acento de texto índigo-400 #818cf8 / índigo-300
 *   #a5b4fc, com preenchimento profundo próprio (--accent-fill).
 * - Contraste WCAG ≥ 4,5:1: branco sobre cada ponta do gradiente do
 *   botão primário (claro e escuro), texto de acento sobre o cartão
 *   (claro e escuro) e texto do botão suave sobre o seu fundo.
 * - .btn-primary usa o gradiente profundo (from-accent-fill
 *   to-accent-fill-strong) com hover visível (brightness-110).
 * - Desabilitado é cinza chapado, sem gradiente e sem transparência
 *   (nunca confundível com ativo); nenhum `disabled:opacity-55` nas
 *   classes de botão.
 * - O botão "Analisar" do cartão ATS é primário e está habilitado
 *   (sem atributo disabled).
 * - Nenhum texto branco sobre `bg-accent` restante: os selos com texto
 *   branco usam `bg-accent-fill` (no escuro o acento de texto é claro
 *   demais para fundo de selo).
 * - Os botões de IA do editor manual ("Melhorar com IA" no Objetivo e
 *   no Resumo, "Expandir com meus dados" e "Melhorar conquistas") são
 *   primários — não `btn-soft`, que continuava apagado no escuro
 *   (fundo índigo-800 chapado, sem sombra) e parecia desabilitado.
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

function luminance(rgb: [number, number, number]): number {
  const lin = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const css = read('src/index.css');
const tailwind = read('tailwind.config.js');
const home = read('src/pages/HomePage.tsx');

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

// 1. Tokens fortes — modo claro.
check('Tokens claros: acento índigo-700 #4338ca', /--accent:\s*67 56 202/.test(css), '--accent: 67 56 202');
check('Tokens claros: acento forte azul-700 #1d4ed8', /--accent-strong:\s*29 78 216/.test(css), '--accent-strong: 29 78 216');
check('Tokens claros: fundo suave índigo-100 #e0e7ff', /--accent-soft:\s*224 231 255/.test(css), '--accent-soft: 224 231 255');
check('Tokens claros: ciano índigo-600 #4f46e5', /--cyan:\s*79 70 229/.test(css), '--cyan: 79 70 229');
check('Tokens claros: preenchimento índigo-700', /--accent-fill:\s*67 56 202/.test(css), '--accent-fill: 67 56 202');
check('Tokens claros: preenchimento forte azul-700', /--accent-fill-strong:\s*29 78 216/.test(css), '--accent-fill-strong: 29 78 216');

// 2. Tokens fortes — modo escuro.
const darkBlock = /\.dark\s*\{[^}]*\}/s.exec(css)?.[0] ?? '';
check('Tokens escuros: acento índigo-400 #818cf8', /--accent:\s*129 140 248/.test(darkBlock), '.dark --accent: 129 140 248');
check('Tokens escuros: acento forte índigo-300 #a5b4fc', /--accent-strong:\s*165 180 252/.test(darkBlock), '.dark --accent-strong: 165 180 252');
check('Tokens escuros: fundo suave índigo-800 #3730a3', /--accent-soft:\s*55 48 163/.test(darkBlock), '.dark --accent-soft: 55 48 163');
check('Tokens escuros: preenchimento índigo-600 #4f46e5', /--accent-fill:\s*79 70 229/.test(darkBlock), '.dark --accent-fill: 79 70 229');
check('Tokens escuros: preenchimento forte azul-600 #2563eb', /--accent-fill-strong:\s*37 99 235/.test(darkBlock), '.dark --accent-fill-strong: 37 99 235');
check(
  'tailwind: accent-fill exposto como cor',
  /'accent-fill':\s*'rgb\(var\(--accent-fill\)/.test(tailwind) &&
    /'accent-fill-strong':\s*'rgb\(var\(--accent-fill-strong\)/.test(tailwind),
  'accent-fill e accent-fill-strong no tailwind.config.js',
);

// 3. Contraste WCAG ≥ 4,5:1.
const white: [number, number, number] = [255, 255, 255];
const cardLight: [number, number, number] = [255, 255, 255];
const cardDark: [number, number, number] = [30, 41, 59];
const pairs: Array<[string, [number, number, number], [number, number, number]]> = [
  ['branco sobre índigo-700 (botão claro, início)', white, [67, 56, 202]],
  ['branco sobre azul-700 (botão claro, fim)', white, [29, 78, 216]],
  ['branco sobre índigo-600 (botão escuro, início)', white, [79, 70, 229]],
  ['branco sobre azul-600 (botão escuro, fim)', white, [37, 99, 235]],
  ['índigo-700 sobre cartão claro (link claro)', [67, 56, 202], cardLight],
  ['azul-700 sobre cartão claro (link forte claro)', [29, 78, 216], cardLight],
  ['índigo-400 sobre cartão escuro (link escuro)', [129, 140, 248], cardDark],
  ['índigo-300 sobre cartão escuro (link forte escuro)', [165, 180, 252], cardDark],
  ['azul-700 sobre índigo-100 (botão suave claro)', [29, 78, 216], [224, 231, 255]],
  ['índigo-300 sobre índigo-800 (botão suave escuro)', [165, 180, 252], [55, 48, 163]],
];
for (const [name, fg, bg] of pairs) {
  const ratio = contrast(fg, bg);
  check(`Contraste ${name} ≥ 4,5:1`, ratio >= 4.5, `${ratio.toFixed(2)}:1`);
}

// 4. Botão primário: gradiente profundo + hover visível.
check(
  'btn-primary: gradiente profundo do preenchimento',
  /\.btn-primary\s*\{[^}]*from-accent-fill to-accent-fill-strong/s.test(css),
  'from-accent-fill to-accent-fill-strong',
);
check(
  'btn-primary: hover visível (brightness-110)',
  /\.btn-primary\s*\{[^}]*hover:brightness-110/s.test(css),
  'hover:brightness-110',
);
check(
  'btn-soft: borda de acento para parecer clicável',
  /\.btn-soft\s*\{[^}]*border border-accent\/25/s.test(css) &&
    /\.btn-soft\s*\{[^}]*hover:border-accent\/60/s.test(css),
  'border-accent/25 + hover:border-accent/60',
);

// 5. Desabilitado é cinza chapado, nunca azul transparente.
check(
  'Botões: nenhum disabled:opacity-55 nas classes',
  !/\.btn-(primary|secondary|success|soft|ghost)\s*\{[^}]*disabled:opacity-55/s.test(css),
  'sem disabled:opacity-55 em .btn-*',
);
check(
  'Desabilitado claro: cinza slate-300 sem gradiente',
  /\.btn-primary:disabled[\s\S]*?background-image:\s*none/.test(css) &&
    /\.btn-primary:disabled[\s\S]*?background-color:\s*rgb\(203 213 225\)/.test(css),
  'background-image: none + rgb(203 213 225)',
);
check(
  'Desabilitado escuro: cinza slate-700 sem gradiente',
  /\.dark \.btn-primary:disabled[\s\S]*?background-color:\s*rgb\(51 65 85\)/.test(css),
  'rgb(51 65 85)',
);

// 6. Botão "Analisar" do cartão ATS é primário e habilitado.
const analisar = /<button[^>]*onClick=\{\(\) => onNavigate\('curriculo'\)\}[\s\S]*?>\s*Analisar\s*<\/button>/.exec(home)?.[0] ?? '';
check(
  'ATS: botão "Analisar" usa btn-primary',
  /btn-primary/.test(analisar) && !/btn-soft/.test(analisar),
  'className btn-primary no cartão "Currículo base carregado"',
);
check('ATS: botão "Analisar" está habilitado (sem disabled)', !/disabled/.test(analisar), 'sem atributo disabled');

// 7. Nenhum texto branco sobre bg-accent restante (só bg-accent-fill).
const whiteOnAccent: string[] = [];
for (const f of srcFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ROOT, f);
  if (/bg-accent (text-white|text-on-accent)|focus:bg-accent(?![-\w])/.test(src)) {
    whiteOnAccent.push(rel);
  }
}
check(
  'Selos com texto branco usam bg-accent-fill',
  whiteOnAccent.length === 0,
  whiteOnAccent.join('; ') || 'nenhuma ocorrência de bg-accent com texto branco',
);

// 8. Botões de IA do editor manual são primários (não btn-soft).
//    Motivo: o .btn-soft continuava apagado no escuro — fundo índigo-800
//    chapado, sem sombra — e o "Melhorar com IA" parecia desabilitado,
//    mesmo habilitado. Os botões grandes de IA ("Gerar currículo com
//    IA", "Gerar carta com IA", "Analisar currículo") já eram primários;
//    só os pequenos do editor manual tinham ficado para trás.
const resumePage = read('src/pages/ResumePage.tsx');
const buttonBlocks = [...resumePage.matchAll(/<button[\s\S]*?<\/button>/g)].map((m) => m[0]);
const aiLabels = ['Melhorar com IA', 'Expandir com meus dados', 'Melhorar conquistas'];
for (const label of aiLabels) {
  const blocks = buttonBlocks.filter((b) => b.includes(label));
  check(
    `IA: botão "${label}" existe no editor manual`,
    blocks.length >= 1,
    `${blocks.length} ocorrência(s)`,
  );
  for (const b of blocks) {
    check(
      `IA: "${label}" usa btn-primary (não btn-soft)`,
      /btn-primary/.test(b) && !/btn-soft/.test(b),
      'className btn-primary',
    );
  }
}
// Nenhum botão de IA em nenhum arquivo usa btn-soft.
const aiSoftButtons: string[] = [];
for (const f of srcFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const rel = path.relative(ROOT, f);
  for (const m of src.matchAll(/<button[\s\S]*?<\/button>/g)) {
    const b = m[0];
    if (aiLabels.some((l) => b.includes(l)) && /btn-soft/.test(b)) {
      aiSoftButtons.push(`${rel}: ${aiLabels.find((l) => b.includes(l))}`);
    }
  }
}
check(
  'IA: nenhum botão de IA usa btn-soft em todo o src',
  aiSoftButtons.length === 0,
  aiSoftButtons.join('; ') || 'nenhum',
);
// Os botões "Melhorar" seguem com disabled ligado ao improvingKey, e o
// estilo de desabilitado já é cinza chapado (seção 5) — habilitado e
// desabilitado são inconfundíveis.
for (const label of ['Melhorar com IA', 'Melhorar conquistas']) {
  const blocks = buttonBlocks.filter((b) => b.includes(label));
  check(
    `IA: "${label}" tem disabled ligado ao improvingKey`,
    blocks.length > 0 && blocks.every((b) => /disabled=\{improvingKey ===/.test(b)),
    'disabled={improvingKey === ...}',
  );
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passaram.`);
if (failed.length > 0) {
  console.log(`FALHOU: ${failed.map((f) => f.name).join('; ')}`);
  process.exit(1);
}
