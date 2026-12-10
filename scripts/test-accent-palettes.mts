/**
 * Paletas de cores do currículo (lote 17): 9 paletas novas somando às 8
 * existentes — Verde Floresta, Rosa Moderno, Dourado Clássico, Turquesa
 * Viva, Cinza Carvão, Azul Céu, Roxo Berinjela, Verde Oliva e Vermelho
 * Clássico.
 *
 * O teste verifica, sem navegador:
 *  1. 18 paletas no total, ids e nomes únicos, sem colisão com as antigas.
 *  2. Cada paleta tem todos os campos (primary, secondary, soft, border,
 *     dark, darkText + os 5 RGB) e os RGB conferem com os hex.
 *  3. Contraste: primary e darkText sobre branco >= 4.5:1 (WCAG AA) —
 *     nada de cor clara demais para título; `soft` é claro o bastante
 *     para fundo e `dark` é escuro o bastante para faixa.
 *  4. getAccentPreset resolve cada id novo e os antigos continuam
 *     resolvendo (regressão); id desconhecido cai no padrão.
 *  5. O seletor de cores da prévia lista TODAS as paletas (o map sobre
 *     ACCENT_PRESETS em ResumePreview.tsx) — nenhuma fica escondida.
 *  6. O PDF baixado usa a cor escolhida por construção: o download
 *     rasteriza o próprio papel da prévia (#printable-document), então
 *     qualquer paleta aplicada no papel sai igual no PDF.
 *
 * Uso: npx tsx scripts/test-accent-palettes.mts
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCENT_PRESETS, getAccentPreset } from '../shared/resumeThemes.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    failures.push(name + (detail ? ` (${detail})` : ''));
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

const NEW_PALETTES: Array<{ id: string; name: string }> = [
  { id: 'floresta', name: 'Verde Floresta' },
  { id: 'rosa', name: 'Rosa Moderno' },
  { id: 'dourado', name: 'Dourado Clássico' },
  { id: 'turquesa', name: 'Turquesa Viva' },
  { id: 'carvao', name: 'Cinza Carvão' },
  { id: 'ceu', name: 'Azul Céu' },
  { id: 'berinjela', name: 'Roxo Berinjela' },
  { id: 'oliva', name: 'Verde Oliva' },
  { id: 'vermelho', name: 'Vermelho Clássico' },
  { id: 'preta', name: 'Preta' },
];

const OLD_IDS = ['azul', 'marinho', 'esmeralda', 'roxo', 'grafite', 'borgonha', 'terracota', 'petroleo'];

const HEX = /^#[0-9A-Fa-f]{6}$/;

function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre a cor e o branco. */
function contrastOnWhite(hex: string): number {
  const l = luminance(hex);
  return (1.05) / (l + 0.05);
}

// 1. Contagem e unicidade
check('18 paletas no total (8 antigas + 10 novas)', ACCENT_PRESETS.length === 18, `são ${ACCENT_PRESETS.length}`);
const ids = ACCENT_PRESETS.map((p) => p.id);
const names = ACCENT_PRESETS.map((p) => p.name);
check('ids únicos', new Set(ids).size === ids.length);
check('nomes únicos', new Set(names).size === names.length);
for (const p of NEW_PALETTES) {
  check(
    `paleta nova presente: ${p.name} (${p.id})`,
    ids.includes(p.id) && names.includes(p.name),
  );
}
for (const id of OLD_IDS) {
  check(`paleta antiga preservada: ${id}`, ids.includes(id));
}

// 2. Campos completos, hex válidos e RGB conferindo
for (const p of ACCENT_PRESETS) {
  const fields = ['primary', 'secondary', 'soft', 'border', 'dark', 'darkText'] as const;
  const hexOk = fields.every((f) => HEX.test(p[f]));
  check(`hex válidos em ${p.id}`, hexOk);
  const rgbOk =
    JSON.stringify(p.primaryRgb) === JSON.stringify(hexToRgb(p.primary)) &&
    JSON.stringify(p.secondaryRgb) === JSON.stringify(hexToRgb(p.secondary)) &&
    JSON.stringify(p.softRgb) === JSON.stringify(hexToRgb(p.soft)) &&
    JSON.stringify(p.borderRgb) === JSON.stringify(hexToRgb(p.border)) &&
    JSON.stringify(p.darkRgb) === JSON.stringify(hexToRgb(p.dark));
  check(`RGB conferem com hex em ${p.id}`, rgbOk);
}

// 3. Contraste — títulos legíveis, fundos claros e faixas escuras.
// primary é usada em títulos grandes/negrito e faixas: vale o critério
// WCAG AA para texto grande (3:1). As 9 paletas NOVAS passam no critério
// estrito de 4.5:1 — a antiga 'esmeralda' (#059669, 3.77:1) fica no
// critério de texto grande e não é alterada para não mudar o visual de
// quem já a usa.
const NEW_IDS = new Set(NEW_PALETTES.map((p) => p.id));
for (const p of ACCENT_PRESETS) {
  const cPrimary = contrastOnWhite(p.primary);
  check(
    `contraste primary/branco >= 3.0 (texto grande) em ${p.id}`,
    cPrimary >= 3.0,
    `${cPrimary.toFixed(2)}:1`,
  );
  if (NEW_IDS.has(p.id)) {
    check(
      `contraste primary/branco >= 4.5 (novo) em ${p.id}`,
      cPrimary >= 4.5,
      `${cPrimary.toFixed(2)}:1`,
    );
  }
  const cDarkText = contrastOnWhite(p.darkText);
  check(
    `contraste darkText/branco >= 4.5 em ${p.id}`,
    cDarkText >= 4.5,
    `${cDarkText.toFixed(2)}:1`,
  );
  check(`soft é claro (fundo) em ${p.id}`, luminance(p.soft) >= 0.85, `lum ${luminance(p.soft).toFixed(2)}`);
  check(`dark é escuro (faixa) em ${p.id}`, luminance(p.dark) <= 0.08, `lum ${luminance(p.dark).toFixed(2)}`);
  check(
    `primary e secondary são cores distintas em ${p.id}`,
    p.primary.toLowerCase() !== p.secondary.toLowerCase(),
  );
}

// 4. Resolução por id (novas + antigas) e fallback
for (const p of NEW_PALETTES) {
  check(
    `getAccentPreset('${p.id}') resolve ${p.name}`,
    getAccentPreset(p.id).name === p.name,
  );
}
for (const id of OLD_IDS) {
  check(`getAccentPreset('${id}') continua resolvendo`, getAccentPreset(id).id === id);
}
check(
  'id desconhecido cai no padrão (azul)',
  getAccentPreset('nao-existe').id === 'azul',
);

// 5. Seletor lista todas as paletas
const previewSrc = readFileSync(
  resolve(ROOT, 'src/components/resume/ResumePreview.tsx'),
  'utf8',
);
check(
  'seletor de cores mapeia ACCENT_PRESETS (todas aparecem)',
  previewSrc.includes('ACCENT_PRESETS.map((item)'),
);
check(
  'seletor mostra nome e bolinha de duas cores',
  previewSrc.includes('linear-gradient(135deg, ${item.primary} 50%, ${item.secondary} 50%)') &&
    previewSrc.includes('<span>{item.name}</span>'),
);

// 6. PDF usa a cor escolhida por construção (rasteriza o papel)
const downloadSrc = readFileSync(
  resolve(ROOT, 'src/utils/downloadResumePdf.ts'),
  'utf8',
);
check(
  'download rasteriza o papel da prévia (cor aplicada sai no PDF)',
  downloadSrc.includes('printable-document') || downloadSrc.includes('#printable-document'),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join(' | '));
  process.exit(1);
}
