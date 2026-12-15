/**
 * Opção PCD com tipo de deficiência.
 *
 * Guilherme pediu (2026-12-15): ao selecionar a opção PCD, têm que
 * aparecer as opções do tipo de deficiência que a pessoa tiver.
 * Regras: campo opcional, só a própria pessoa marca no editor
 * manual; importação/IA nunca preenchem; desmarcar limpa tipo e
 * texto; "outra" guarda texto livre higienizado; no filtro de
 * vagas PCD, vaga que especifica outro tipo sai, vaga que não
 * especifica tipo continua.
 *
 * Uso: npx tsx scripts/test-pcd.mts
 */
import {
  buildLabeledContactItems,
  sanitizeParsedContact,
} from '../shared/contactUtils.ts';
import {
  DISABILITY_TYPES,
  disabilityTypeLabel,
  disabilityTypesMentionedInJob,
  formatPcdDisplay,
  isPcdSearchQuery,
  needsPcdResearch,
  jobMatchesDisabilityType,
  pcdSearchVariants,
  sanitizeDisabilityOther,
  sanitizePcdFields,
  withPcdSearchTerm,
} from '../shared/pcdUtils.ts';
import { inferJobAttributes } from '../shared/jobFilters.ts';
import { readFileSync } from 'node:fs';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

console.log('Opções de tipo de deficiência:');
check(
  'são 8 opções, na ordem combinada',
  DISABILITY_TYPES.map((o) => o.label).join('|') ===
    'Física/motora|Visual|Auditiva|Intelectual|Psicossocial/mental|Múltipla|Reabilitado do INSS|Outra',
  DISABILITY_TYPES.map((o) => o.label).join('|'),
);

console.log('Exibição no currículo:');
check(
  'sem marcar PCD não exibe nada',
  formatPcdDisplay({ isPcd: false, disabilityType: 'visual' }) === '',
);
check(
  'PCD sem tipo exibe só "PCD"',
  formatPcdDisplay({ isPcd: true, disabilityType: '' }) === 'PCD',
);
check(
  'PCD física/motora',
  formatPcdDisplay({ isPcd: true, disabilityType: 'fisica' }) ===
    'PCD — Física/motora',
);
check(
  'PCD outra com texto livre',
  formatPcdDisplay({
    isPcd: true,
    disabilityType: 'outra',
    disabilityOther: '  deficiência   rara ',
  }) === 'PCD — Outra: deficiência rara',
);
check(
  'tipo desconhecido não vira texto solto',
  formatPcdDisplay({
    isPcd: true,
    // @ts-expect-error valor fora da lista, vindo de dado guardado antigo
    disabilityType: 'inventado',
  }) === 'PCD',
);
const items = buildLabeledContactItems({
  email: 'a@exemplo.com',
  phone: '',
  location: '',
  isPcd: true,
  disabilityType: 'auditiva',
  disabilityOther: '',
  linkedin: '',
  portfolio: '',
});
check(
  'contato rotulado traz "PCD: Auditiva" (prévia e PDF, todos os modelos)',
  items.some((i) => i.label === 'PCD' && i.value === 'Auditiva'),
  JSON.stringify(items),
);
const itemsSemPcd = buildLabeledContactItems({
  email: 'a@exemplo.com',
  phone: '',
  location: '',
  linkedin: '',
  portfolio: '',
});
check(
  'quem não marcou não tem item PCD no currículo',
  !itemsSemPcd.some((i) => i.label === 'PCD'),
);

console.log('Limpeza ao desmarcar / higienização:');
check(
  'desmarcar limpa tipo e texto',
  JSON.stringify(
    sanitizePcdFields({
      isPcd: false,
      disabilityType: 'outra',
      disabilityOther: 'x',
    }),
  ) === JSON.stringify({ isPcd: false, disabilityType: '', disabilityOther: '' }),
);
check(
  'texto livre só existe com "outra"',
  sanitizePcdFields({
    isPcd: true,
    disabilityType: 'visual',
    disabilityOther: 'não deve ficar',
  }).disabilityOther === '',
);
check(
  'texto livre é cortado em 80 caracteres e sem controle',
  sanitizeDisabilityOther(`a\u0007${'b'.repeat(100)}`).length === 80,
);
check(
  'rótulo de reabilitado do INSS',
  disabilityTypeLabel('reabilitado-inss') === 'Reabilitado do INSS',
);

console.log('Importação/IA nunca inventa PCD:');
const parsed = sanitizeParsedContact({
  fullName: 'Pessoa Teste',
  isPcd: true,
  disabilityType: 'fisica',
  disabilityOther: 'x',
});
check(
  'contato vindo de parser/IA sai sem PCD',
  parsed.isPcd === false &&
    parsed.disabilityType === '' &&
    parsed.disabilityOther === '',
  JSON.stringify(parsed),
);

console.log('Filtro de vagas PCD por tipo:');
check(
  'vaga que cita deficiência visual é reconhecida',
  disabilityTypesMentionedInJob(
    'Vaga PCD para pessoas com deficiência visual',
  ).includes('visual'),
);
check(
  'vaga PCD genérica continua para quem escolheu visual',
  jobMatchesDisabilityType('Vaga exclusiva PCD', 'visual') === true,
);
check(
  'vaga só para deficiência auditiva sai para quem escolheu visual',
  jobMatchesDisabilityType(
    'Vaga PCD: deficiência auditiva',
    'visual',
  ) === false,
);
check(
  'vaga para deficiência auditiva fica para quem escolheu auditiva',
  jobMatchesDisabilityType(
    'Vaga PCD: deficiência auditiva',
    'auditiva',
  ) === true,
);
check(
  'sem tipo escolhido, toda vaga PCD fica',
  jobMatchesDisabilityType('Vaga PCD: deficiência auditiva', '') === true,
);
check(
  'reabilitado do INSS é reconhecido',
  jobMatchesDisabilityType(
    'Vaga para reabilitado do INSS',
    'reabilitado-inss',
  ) === true,
);
check(
  '"outra" com texto casa vaga que cita o texto',
  jobMatchesDisabilityType(
    'Vaga PCD: nanismo',
    'outra',
    'nanismo',
  ) === true,
);

console.log('Telas: opções aparecem ao selecionar PCD:');
const resumePage = readFileSync('src/pages/ResumePage.tsx', 'utf8');
const jobsPage = readFileSync('src/pages/JobsPage.tsx', 'utf8');
check(
  'editor do currículo tem o campo PCD e as opções de tipo',
  resumePage.includes('Pessoa com deficiência (PCD) (opcional)') &&
    resumePage.includes('Qual é o tipo da sua deficiência?') &&
    resumePage.includes('DISABILITY_TYPES.map'),
);
check(
  'filtro de vagas mostra as opções ao selecionar PCD',
  jobsPage.includes("pcdFilter === 'pcd'") &&
    jobsPage.includes('PcdTypeOptions') &&
    jobsPage.includes('Tipo de deficiência:'),
);
check(
  'nenhuma tela nova cita a palavra proibida do exemplo antigo',
  !/mariana/i.test(resumePage) && !/mariana/i.test(jobsPage),
);

console.log('Busca de vagas PCD nas fontes (2026-12-15):');
check(
  'filtro PCD sem cargo busca "PCD" nas fontes',
  withPcdSearchTerm('', true) === 'PCD',
);
check(
  'filtro PCD combina com o cargo digitado',
  withPcdSearchTerm('auxiliar administrativo', true) ===
    'auxiliar administrativo PCD',
);
check(
  'sem filtro PCD o termo fica como digitado',
  withPcdSearchTerm('auxiliar administrativo', false) ===
    'auxiliar administrativo' && withPcdSearchTerm('', false) === '',
);
check(
  'termo que já é PCD não duplica',
  withPcdSearchTerm('vaga PCD', true) === 'vaga PCD' &&
    withPcdSearchTerm('pessoa com deficiência', true) ===
      'pessoa com deficiência',
);
check(
  'reconhece busca PCD nas variações',
  isPcdSearchQuery('PCD') &&
    isPcdSearchQuery('auxiliar pcd') &&
    isPcdSearchQuery('pessoas com deficiência') &&
    !isPcdSearchQuery('auxiliar administrativo'),
);
check(
  'segunda rodada: "PCD" vira "pessoa com deficiência"',
  JSON.stringify(pcdSearchVariants('PCD')) ===
    JSON.stringify(['pessoa com deficiência']),
);
check(
  'segunda rodada mantém o cargo digitado',
  JSON.stringify(pcdSearchVariants('auxiliar administrativo PCD')) ===
    JSON.stringify(['auxiliar administrativo pessoa com deficiência']),
);
check(
  'segunda rodada inversa quando o termo já é "pessoa com deficiência"',
  JSON.stringify(pcdSearchVariants('pessoa com deficiência')) ===
    JSON.stringify(['PCD']),
);
check(
  'busca normal não tem segunda rodada PCD',
  pcdSearchVariants('desenvolvedor').length === 0 &&
    pcdSearchVariants('').length === 0,
);
check(
  'ligar/desligar PCD refaz a busca (chip e cartão de Filtros)',
  jobsPage.includes('handlePcdFilter') &&
    jobsPage.includes('withPcdSearchTerm(') &&
    !jobsPage.includes('setPcdFilter(pcdFilter'),
);

console.log('Detecção ampla de vaga PCD:');
const pcdTitles: Array<[string, string]> = [
  ['Operador de Caixa (PCD)', ''],
  ['Auxiliar Administrativo', 'Vaga exclusiva para pessoas com deficiência'],
  ['Banco de Talentos', 'Vaga afirmativa para pessoas com deficiência'],
  ['Assistente', 'Oportunidade inclusiva - inclusão de pessoas com deficiência'],
  ['Auxiliar de Produção', 'Vaga pela lei de cotas'],
  ['Atendente', 'Também para reabilitado do INSS'],
  ['Vaga para deficiente auditivo', ''],
];
for (const [title, desc] of pcdTitles) {
  check(
    `detecta PCD: "${title}"`,
    inferJobAttributes(title, desc).isPcd === true,
  );
}
check(
  'vaga comum não vira PCD',
  inferJobAttributes(
    'Analista Administrativo',
    'Rotinas administrativas e planilhas',
  ).isPcd !== true,
);
check(
  '"vaga afirmativa" de outro recorte não vira PCD sozinha',
  inferJobAttributes(
    'Analista - Vaga Afirmativa para Mulheres',
    'Processo seletivo afirmativo',
  ).isPcd !== true,
);

console.log('Tela PCD não fica presa no feed geral (2026-12-15, "só dois"):');
check('PCD ligado + feed geral na tela -> refazer busca PCD', needsPcdResearch(true, ''));
check('PCD ligado + busca comum na tela -> refazer busca PCD', needsPcdResearch(true, 'auxiliar administrativo'));
check('PCD ligado + busca PCD na tela -> não refazer', !needsPcdResearch(true, 'PCD'));
check('PCD ligado + cargo+PCD na tela -> não refazer', !needsPcdResearch(true, 'auxiliar administrativo PCD'));
check('PCD desligado -> nunca refazer', !needsPcdResearch(false, ''));
{
  const jobsPage = readFileSync(new URL('../src/pages/JobsPage.tsx', import.meta.url), 'utf8');
  check('resposta antiga não sobrescreve busca nova (sequência)', jobsPage.includes('searchSeqRef') && jobsPage.includes('seq !== searchSeqRef.current'));
  check('auto-correção PCD ligada na tela', jobsPage.includes('needsPcdResearch('));
  const server = readFileSync(new URL('../server/index.ts', import.meta.url), 'utf8');
  check('index.html sem cache no servidor', server.includes("Cache-Control', 'no-cache'"));
  const banner = readFileSync(new URL('../src/components/UpdateBanner.tsx', import.meta.url), 'utf8');
  check('aviso de nova versão existe', banner.includes('Nova versão do VagaCerta'));
}

console.log(`\n${passed} passaram, ${failed} falharam.`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
