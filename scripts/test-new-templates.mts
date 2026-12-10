/**
 * Novos modelos de currículo (lote 41): 12 modelos novos inspirados em
 * Canva, Novoresume, Resume.io, Zety e FlowCV — layouts originais, sem
 * copiar nenhum design protegido pixel a pixel.
 *
 *  - protocolo — Protocolo Formal (classicos, formal-protocol)
 *  - respiro — Respiro Minimal (classicos, air-minimal)
 *  - tradicional — Tradicional Plus (classicos, classic-plus)
 *  - dupla — Coluna Dupla (colunas, split-columns)
 *  - onda — Onda Criativa (modernos, wave-topbar)
 *  - inicio — Primeiro Passo (modernos, starter-box)
 *  - codigo — Código Tech (modernos, code-tech)
 *  - cuidado — Cuidado & Saúde (modernos, care-soft)
 *  - meta — Meta Comercial (destaque, sales-kpi)
 *  - portifolio — Portfólio Design (modernos, portfolio-block)
 *  - conselho — Conselho Executivo (destaque, executive-corner)
 *  - fluxo — Fluxo Moderno (modernos, flow-rail)
 *
 * O teste verifica, sem navegador:
 *  1. Galeria: 41 modelos no total e contagens por grupo
 *     (Todos 41 · 2 Colunas 5 · Destaque 10 · Modernos 17 · Clássicos 9).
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
 *  6. PDF leve: os modelos novos usam só cores sólidas (nada de
 *     gradiente grande ou sombra pesada) para o JPEG do download
 *     continuar leve — a seção 8 de test-pdf-preview-fidelity trava
 *     1 página abaixo de 512 KB.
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
  group: 'destaque' | 'modernos' | 'classicos' | 'colunas';
  layoutKind: string;
}> = [
  { id: 'protocolo', name: 'Protocolo Formal', group: 'classicos', layoutKind: 'formal-protocol' },
  { id: 'respiro', name: 'Respiro Minimal', group: 'classicos', layoutKind: 'air-minimal' },
  { id: 'tradicional', name: 'Tradicional Plus', group: 'classicos', layoutKind: 'classic-plus' },
  { id: 'dupla', name: 'Coluna Dupla', group: 'colunas', layoutKind: 'split-columns' },
  { id: 'onda', name: 'Onda Criativa', group: 'modernos', layoutKind: 'wave-topbar' },
  { id: 'inicio', name: 'Primeiro Passo', group: 'modernos', layoutKind: 'starter-box' },
  { id: 'codigo', name: 'Código Tech', group: 'modernos', layoutKind: 'code-tech' },
  { id: 'cuidado', name: 'Cuidado & Saúde', group: 'modernos', layoutKind: 'care-soft' },
  { id: 'meta', name: 'Meta Comercial', group: 'destaque', layoutKind: 'sales-kpi' },
  { id: 'portifolio', name: 'Portfólio Design', group: 'modernos', layoutKind: 'portfolio-block' },
  { id: 'conselho', name: 'Conselho Executivo', group: 'destaque', layoutKind: 'executive-corner' },
  { id: 'fluxo', name: 'Fluxo Moderno', group: 'modernos', layoutKind: 'flow-rail' },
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
check('total de modelos é 41', RESUME_TEMPLATES.length === 41, `são ${RESUME_TEMPLATES.length}`);
const countGroup = (g: string) => RESUME_TEMPLATES.filter((t) => t.group === g).length;
check('2 Colunas: 5', countGroup('colunas') === 5, `são ${countGroup('colunas')}`);
check('Destaque: 10', countGroup('destaque') === 10, `são ${countGroup('destaque')}`);
check('Modernos: 17', countGroup('modernos') === 17, `são ${countGroup('modernos')}`);
check('Clássicos: 9', countGroup('classicos') === 9, `são ${countGroup('classicos')}`);
check(
  'soma dos grupos é 41',
  countGroup('colunas') + countGroup('destaque') + countGroup('modernos') + countGroup('classicos') === 41,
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
  { title: 'Programador', expected: 'codigo', note: 'programador' },
  { title: 'Programadora Júnior', expected: 'codigo', note: 'programadora' },
  { title: 'Enfermeiro', expected: 'cuidado', note: 'enfermeiro (antes da Linha do Tempo)' },
  { title: 'Fisioterapeuta', expected: 'cuidado', note: 'fisioterapeuta' },
  { title: 'Nutricionista', expected: 'cuidado', note: 'nutricionista' },
  { title: 'Farmacêutico', expected: 'cuidado', note: 'farmacêutico' },
  { title: 'Técnico de Enfermagem', expected: 'cuidado', note: 'técnico de enfermagem' },
  { title: 'Representante Comercial', expected: 'meta', note: 'representante comercial' },
  { title: 'Executivo de Vendas', expected: 'meta', note: 'executivo de vendas' },
  { title: 'Gerente de Vendas', expected: 'meta', note: 'gerente de vendas' },
  { title: 'Executivo de Contas', expected: 'meta', note: 'executivo de contas' },
  { title: 'Conselheiro', expected: 'conselho', note: 'conselheiro' },
  { title: 'Membro do Conselho', expected: 'conselho', note: 'membro do conselho' },
  { title: 'Designer de Interiores', expected: 'portifolio', note: 'designer de interiores (antes do Estúdio Criativo)' },
  { title: 'Designer de Moda', expected: 'portifolio', note: 'designer de moda' },
  { title: 'Fotógrafo', expected: 'portifolio', note: 'fotógrafo' },
  // Lote anterior (29) continua valendo.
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

// --- 6. PDF leve: modelos novos só com cores sólidas ---
// O download rasteriza o papel em JPEG q0.85 em 1.5x — gradiente
// grande ou sombra pesada infla o JPEG. Cada branch nova é verificada:
// nada de linear-gradient e nada de sombra interna além da sombra do
// próprio papel (shadow-lg do container, igual aos modelos antigos).
console.log('\n== 6. PDF leve: só cores sólidas nas branches novas ==');
const branchText = (id: string) => {
  const marker = `if (template === '${id}')`;
  const at = previewSrc.indexOf(marker);
  if (at < 0) return '';
  const rest = previewSrc.slice(at + marker.length);
  const next = rest.search(/if \(template === '|Fallback genérico/);
  return next < 0 ? rest : rest.slice(0, next);
};
for (const tpl of NEW_TEMPLATES) {
  const branch = branchText(tpl.id);
  check(
    `${tpl.id}: sem linear-gradient (cor sólida, JPEG leve)`,
    branch.length > 0 && !branch.includes('linear-gradient'),
  );
  const innerShadows = (branch.match(/shadow-(sm|md|xl|2xl|inner)/g) || []).length;
  check(
    `${tpl.id}: sem sombra interna pesada (só a shadow-lg do papel)`,
    branch.length > 0 && innerShadows === 0,
  );
}

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join(' | '));
  process.exit(1);
}
