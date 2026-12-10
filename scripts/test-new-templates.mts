/**
 * Novos modelos de currículo (lote 29): 7 modelos novos inspirados em
 * Canva, Novoresume, Resume.io, Zety e FlowCV — layouts originais, sem
 * copiar nenhum design protegido pixel a pixel.
 *
 *  - essencial — Essencial Puro (classicos, centered-clean)
 *  - viva — Viva Criativo (modernos, vivid-topbar)
 *  - sobrio — Sóbrio Executivo (destaque, boardroom-serif)
 *  - foco — Foco em Habilidades (modernos, skills-panel)
 *  - jornada — Jornada Profissional (modernos, journey-rail)
 *  - cartao — Cartão Pessoal (destaque, identity-card)
 *  - atspro — ATS Pro (modernos, ats-table)
 *
 * O teste verifica, sem navegador:
 *  1. Galeria: 29 modelos no total e contagens por grupo
 *     (Todos 29 · 2 Colunas 4 · Destaque 8 · Modernos 11 · Clássicos 6).
 *  2. Cada modelo novo existe em RESUME_TEMPLATES com nome, grupo,
 *     categoria e layoutKind próprios — nenhum id duplicado, nenhum
 *     layoutKind repetido entre os novos.
 *  3. Cada modelo novo tem branch própria de prévia em
 *     ResumePreview.tsx e miniatura própria — nenhum cai no genérico
 *     (as branches ficam antes do fallback).
 *  4. Fidelidade prévia x PDF: o download baixa direto rasterizando
 *     o próprio papel da prévia (downloadResumePdfFromPaper), sem
 *     caminho jsPDF por modelo — o helper é agnóstico ao modelo
 *     (rasteriza #printable-document), então todo modelo com branch de
 *     prévia sai no PDF igual à tela. O teste confirma que os dois
 *     pontos de download usam esse caminho compartilhado e que não
 *     existe desenho jsPDF de currículo.
 *  5. Recomendação automática (recommendStyleForJob): os novos modelos
 *     são sugeridos para os cargos certos, sem quebrar as
 *     recomendações existentes (primeiro emprego, aprendiz, design,
 *     consultoria de projetos).
 *
 * Uso: npx tsx scripts/test-new-templates.mts
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RESUME_TEMPLATES,
  recommendStyleForJob,
} from '../shared/resumeThemes.ts';
import type { TemplateId } from '../shared/types.ts';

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

const NEW_TEMPLATES: Array<{
  id: TemplateId;
  name: string;
  group: 'destaque' | 'modernos' | 'classicos';
  layoutKind: string;
}> = [
  { id: 'essencial', name: 'Essencial Puro', group: 'classicos', layoutKind: 'centered-clean' },
  { id: 'viva', name: 'Viva Criativo', group: 'modernos', layoutKind: 'vivid-topbar' },
  { id: 'sobrio', name: 'Sóbrio Executivo', group: 'destaque', layoutKind: 'boardroom-serif' },
  { id: 'foco', name: 'Foco em Habilidades', group: 'modernos', layoutKind: 'skills-panel' },
  { id: 'jornada', name: 'Jornada Profissional', group: 'modernos', layoutKind: 'journey-rail' },
  { id: 'cartao', name: 'Cartão Pessoal', group: 'destaque', layoutKind: 'identity-card' },
  { id: 'atspro', name: 'ATS Pro', group: 'modernos', layoutKind: 'ats-table' },
];

const previewSrc = readFileSync(
  resolve(ROOT, 'src/components/resume/ResumePreview.tsx'),
  'utf8',
);
const printSrc = readFileSync(
  resolve(ROOT, 'src/utils/downloadResumePdf.ts'),
  'utf8',
);
const pdfExportSrc = readFileSync(
  resolve(ROOT, 'src/utils/pdfExport.ts'),
  'utf8',
);
const modalSrc = readFileSync(
  resolve(ROOT, 'src/components/jobs/EmailApplyModal.tsx'),
  'utf8',
);

// --- 1. Galeria e contagens ---
console.log('\n== 1. Galeria e contagens ==');
check('total de modelos é 29', RESUME_TEMPLATES.length === 29, `são ${RESUME_TEMPLATES.length}`);
const countGroup = (g: string) => RESUME_TEMPLATES.filter((t) => t.group === g).length;
check('2 Colunas: 4', countGroup('colunas') === 4, `são ${countGroup('colunas')}`);
check('Destaque: 8', countGroup('destaque') === 8, `são ${countGroup('destaque')}`);
check('Modernos: 11', countGroup('modernos') === 11, `são ${countGroup('modernos')}`);
check('Clássicos: 6', countGroup('classicos') === 6, `são ${countGroup('classicos')}`);
check(
  'soma dos grupos é 29',
  countGroup('colunas') + countGroup('destaque') + countGroup('modernos') + countGroup('classicos') === 29,
);

// --- 2. Entradas dos modelos novos ---
console.log('\n== 2. Entradas dos modelos novos ==');
const ids = RESUME_TEMPLATES.map((t) => t.id);
check(
  'nenhum id duplicado',
  new Set(ids).size === ids.length,
);
const layoutKinds = RESUME_TEMPLATES.map((t) => t.layoutKind);
check(
  'nenhum layoutKind duplicado',
  new Set(layoutKinds).size === layoutKinds.length,
);
for (const tpl of NEW_TEMPLATES) {
  const found = RESUME_TEMPLATES.find((t) => t.id === tpl.id);
  check(
    `${tpl.id}: existe na galeria com nome "${tpl.name}"`,
    !!found && found.name === tpl.name,
  );
  check(
    `${tpl.id}: grupo ${tpl.group}`,
    !!found && found.group === tpl.group,
  );
  check(
    `${tpl.id}: layoutKind ${tpl.layoutKind}`,
    !!found && found.layoutKind === tpl.layoutKind,
  );
  check(
    `${tpl.id}: tem categoria e descrição`,
    !!found && !!found.category && !!found.tagline,
  );
  check(
    `${tpl.id}: tem público recomendado`,
    !!found && !!found.recommendedFor,
  );
}

// --- 3. Branch de prévia + miniatura (nada cai no genérico) ---
console.log('\n== 3. Prévia e miniatura de cada modelo novo ==');
const fallbackIdx = previewSrc.indexOf('// Fallback genérico');
check('fallback genérico existe no fim das branches', fallbackIdx > 0);
for (const tpl of NEW_TEMPLATES) {
  const branchIdx = previewSrc.indexOf(`template === '${tpl.id}'`);
  check(
    `${tpl.id}: tem branch própria de prévia`,
    branchIdx > 0,
  );
  check(
    `${tpl.id}: branch vem antes do fallback (não cai no genérico)`,
    branchIdx > 0 && branchIdx < fallbackIdx,
  );
  check(
    `${tpl.id}: branch renderiza o papel (#printable-document)`,
    (() => {
      const paperIdx = previewSrc.indexOf('id="printable-document"', branchIdx);
      const nextBranchIdx = previewSrc.indexOf(`template === '`, branchIdx + 20);
      const bound = nextBranchIdx > 0 ? nextBranchIdx : fallbackIdx;
      return paperIdx > branchIdx && paperIdx < bound;
    })(),
  );
  check(
    `${tpl.id}: tem miniatura própria na galeria`,
    previewSrc.includes(`id === '${tpl.id}'`),
  );
}

// --- 4. Fidelidade prévia x PDF (caminho compartilhado) ---
console.log('\n== 4. Fidelidade prévia x PDF ==');
check(
  'downloadResumePdfFromPaper rasteriza o papel da prévia (#printable-document)',
  printSrc.includes('export async function downloadResumePdfFromPaper') &&
    printSrc.includes("import html2canvas from 'html2canvas'") &&
    !printSrc.includes('.print()'),
);
check(
  'downloadResumePdfFromPaper é agnóstico ao modelo (nenhum id de modelo no helper)',
  !NEW_TEMPLATES.some((t) => printSrc.includes(`'${t.id}'`)),
);
check(
  'prévia baixa direto pelo papel (handleDownloadPdf usa downloadResumePdfFromPaper)',
  previewSrc.includes('downloadResumePdfFromPaper('),
);
check(
  'modal de e-mail baixa direto pelo mesmo papel',
  modalSrc.includes('downloadResumePdfFromPaper('),
);
check(
  'não existe desenho jsPDF de currículo (só a carta, em pdfExport.ts)',
  !/export function (downloadResumePdf|buildResumePdfDoc)/.test(pdfExportSrc) &&
    !previewSrc.includes('downloadResumePdf(') &&
    !modalSrc.includes('downloadResumePdf('),
);

// --- 5. Recomendação automática ---
console.log('\n== 5. Recomendação automática ==');
const recCases: Array<{ title: string; expected: TemplateId; note: string }> = [
  { title: 'Presidente', expected: 'sobrio', note: 'presidência' },
  { title: 'CEO', expected: 'sobrio', note: 'CEO' },
  { title: 'Diretor Executivo', expected: 'sobrio', note: 'diretor executivo' },
  { title: 'Designer Gráfico', expected: 'viva', note: 'design gráfico' },
  { title: 'Motion Designer', expected: 'viva', note: 'motion' },
  { title: 'Ilustrador', expected: 'viva', note: 'ilustração' },
  { title: 'Técnico de Suporte', expected: 'foco', note: 'suporte técnico' },
  { title: 'Analista de Help Desk', expected: 'foco', note: 'help desk' },
  { title: 'Analista de Suporte ao Usuário', expected: 'foco', note: 'suporte ao usuário' },
  { title: 'Analista Sênior', expected: 'jornada', note: 'analista sênior' },
  { title: 'Especialista Sênior', expected: 'jornada', note: 'especialista sênior' },
  { title: 'Consultor Sênior', expected: 'jornada', note: 'consultor sênior (antes do genérico de consultoria)' },
  { title: 'Freelancer', expected: 'cartao', note: 'freelancer' },
  { title: 'Consultor Independente', expected: 'cartao', note: 'consultor independente (antes do genérico de consultoria)' },
  { title: 'Autônomo', expected: 'cartao', note: 'autônomo' },
];
for (const c of recCases) {
  const rec = recommendStyleForJob({ title: c.title });
  check(
    `"${c.title}" → ${c.expected} (${c.note})`,
    rec.template === c.expected,
    `veio ${rec.template}`,
  );
}
// Regressões: recomendações existentes não mudaram.
const regressionCases: Array<{ title: string; expected: TemplateId }> = [
  { title: 'Jovem Aprendiz', expected: 'aprendiz' },
  { title: 'Aprendiz de Produção', expected: 'aprendiz' },
  { title: 'Designer de Produto', expected: 'criativo' },
  { title: 'Consultor de Projetos', expected: 'suico' },
  { title: 'Vendedor', expected: 'bicolor' },
  { title: 'Auxiliar Administrativo', expected: 'lateral' },
];
for (const c of regressionCases) {
  const rec = recommendStyleForJob({ title: c.title });
  check(
    `regressão: "${c.title}" continua → ${c.expected}`,
    rec.template === c.expected,
    `veio ${rec.template}`,
  );
}

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join(' | '));
  process.exit(1);
}
