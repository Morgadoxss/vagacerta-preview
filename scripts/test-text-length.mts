/**
 * Tamanho curto/médio/longo + "Melhorar com IA" no Objetivo.
 *
 * - contagem de palavras e metas (curto até 40, médio 60–90, longo 100–120);
 * - improveSectionLocally('objective', ...) preserva a vaga declarada e
 *   respeita o tamanho, sem inventar qualificações;
 * - a expansão do objetivo só usa fatos do currículo DIRETAMENTE
 *   ligados ao objetivo declarado (mesma área e mesmo nível): fato de
 *   outra área e cargo sênior para objetivo de entrada ficam de fora;
 * - o resumo NUNCA é expandido sozinho pelo "Melhorar com IA" — fica
 *   curto e avisa, indicando "Expandir com meus dados" (opção
 *   explícita, só para o resumo, com prévia do que será acrescentado);
 * - curto gera texto menor que longo para o mesmo conteúdo (local, sem
 *   chave Gemini — o caminho honesto quando não há IA);
 * - resumo e tópicos também respeitam o tamanho;
 * - texto vazio continua vazio (a IA não inventa conteúdo).
 *
 * Uso: npx tsx scripts/test-text-length.mts
 */
import { expandSectionWithFacts, improveSectionLocally } from '../shared/localEngine.ts';
import {
  findGenericFillers,
  qualityIssues,
  sanitizeGeneratedText,
} from '../shared/relevance.ts';
import {
  countWords,
  getTextLengthMeta,
  isTextLength,
  lengthGuidance,
  trimTextToLength,
} from '../shared/textLength.ts';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    console.log(`ok - ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`FALHOU - ${name}${detail ? ` :: ${detail}` : ''}`);
  }
}

const LONG_SUMMARY =
  'Profissional de tecnologia com experiência em suporte técnico, atendimento ao cliente e organização de processos administrativos. ' +
  'Atuei com manutenção de computadores, instalação de sistemas e redes, além de rotinas de escritório com planilhas e documentos. ' +
  'Tenho facilidade para aprender ferramentas novas, trabalho bem em equipe e busco sempre entregar com qualidade e dentro do prazo. ' +
  'Também já ajudei a treinar colegas novos, documentei procedimentos internos e participei de projetos de melhoria que reduziram retrabalho e organizaram melhor o atendimento. ' +
  'Atualmente curso Análise e Desenvolvimento de Sistemas e procuro uma oportunidade de estágio na área de TI para aplicar o que aprendo e crescer junto com a empresa.';

// --- contagem e metas ---
check('countWords vazio é 0', countWords('') === 0);
check('countWords ignora espaços extras', countWords('  um   dois\ntrês ') === 3);
check('countWords do resumo longo > 90', countWords(LONG_SUMMARY) > 90, `${countWords(LONG_SUMMARY)} palavras`);
check('meta curto é até 40 palavras', getTextLengthMeta('curto').maxWords === 40);
check('meta médio é 60–90 palavras', getTextLengthMeta('medio').minWords === 60 && getTextLengthMeta('medio').maxWords === 90);
check('meta longo é 100–120 palavras', getTextLengthMeta('longo').minWords === 100 && getTextLengthMeta('longo').maxWords === 120);
check('meta inválida cai no médio', getTextLengthMeta('inexistente').id === 'medio');
check('isTextLength valida os três', isTextLength('curto') && isTextLength('medio') && isTextLength('longo') && !isTextLength('gigante'));
check('lengthGuidance curto cita 40', lengthGuidance('curto').includes('40'));
check('lengthGuidance longo cita 100 e 120', lengthGuidance('longo').includes('100') && lengthGuidance('longo').includes('120'));

// --- trim por frases inteiras ---
const trimmedShort = trimTextToLength(LONG_SUMMARY, 'curto');
check('curto corta para até 40 palavras', countWords(trimmedShort.text) <= 40, `${countWords(trimmedShort.text)} palavras`);
check('curto marca que cortou', trimmedShort.trimmed === true);
check('curto mantém frases inteiras', trimmedShort.text.endsWith('.'));
const trimmedLong = trimTextToLength(LONG_SUMMARY, 'longo');
check('longo corta menos que o curto', countWords(trimmedLong.text) >= countWords(trimmedShort.text));
check('texto curto não é alterado', trimTextToLength('Em busca de estágio em TI.', 'curto').trimmed === false);

// --- objetivo: preserva a vaga declarada, sem inventar ---
const objective = 'Em busca de oportunidade de estágio na área de TI, com foco em suporte técnico e desenvolvimento.';
const improvedObjective = improveSectionLocally('objective', objective, undefined, 'medio');
check(
  'objetivo preserva estágio e TI',
  improvedObjective.improvedText.includes('estágio') && improvedObjective.improvedText.includes('TI'),
  improvedObjective.improvedText,
);
check(
  'objetivo não ganha sufixo de resultados inventado',
  !improvedObjective.improvedText.includes('entregas mensuráveis'),
  improvedObjective.improvedText,
);
const longObjective =
  'Em busca de oportunidade de estágio na área de tecnologia da informação com foco em suporte técnico, desenvolvimento de sistemas, banco de dados, redes de computadores, atendimento ao cliente, organização de processos, planilhas e documentação, para aplicar meus conhecimentos e crescer profissionalmente dentro de uma empresa que valorize aprendizado contínuo.';
const shortObjective = improveSectionLocally('objective', longObjective, undefined, 'curto');
const longObjectiveKept = improveSectionLocally('objective', longObjective, undefined, 'longo');
check('objetivo curto respeita 40 palavras', countWords(shortObjective.improvedText) <= 40, `${countWords(shortObjective.improvedText)} palavras`);
check(
  'objetivo curto é menor que o longo',
  countWords(shortObjective.improvedText) < countWords(longObjectiveKept.improvedText),
  `${countWords(shortObjective.improvedText)} < ${countWords(longObjectiveKept.improvedText)}`,
);
check('objetivo curto ainda fala de estágio', shortObjective.improvedText.includes('estágio'));

// --- resumo: curto menor que longo ---
const shortSummary = improveSectionLocally('summary', LONG_SUMMARY, undefined, 'curto');
const longSummary = improveSectionLocally('summary', LONG_SUMMARY, undefined, 'longo');
check('resumo curto respeita 40 palavras', countWords(shortSummary.improvedText) <= 40, `${countWords(shortSummary.improvedText)} palavras`);
check(
  'resumo curto é menor que o longo',
  countWords(shortSummary.improvedText) < countWords(longSummary.improvedText),
  `${countWords(shortSummary.improvedText)} < ${countWords(longSummary.improvedText)}`,
);

// --- tópicos: tamanho total, um por linha ---
const bullets = [
  'Atendimento ao cliente por telefone e presencial com registro em sistema.',
  'Organização de documentos, planilhas de controle e arquivamento de processos administrativos do setor.',
  'Apoio na instalação e configuração de computadores, impressoras e redes internas da empresa.',
  'Controle de estoque de materiais de escritório e solicitação de compras junto a fornecedores.',
  'Elaboração de relatórios mensais de atendimento com indicadores de prazo e satisfação do cliente.',
].join('\n');
const shortBullets = improveSectionLocally('bullets', bullets, undefined, 'curto');
const longBullets = improveSectionLocally('bullets', bullets, undefined, 'longo');
check('tópicos curtos respeitam 40 palavras no total', countWords(shortBullets.improvedText) <= 40, `${countWords(shortBullets.improvedText)} palavras`);
check(
  'tópicos curtos são menos palavras que os longos',
  countWords(shortBullets.improvedText) < countWords(longBullets.improvedText),
  `${countWords(shortBullets.improvedText)} < ${countWords(longBullets.improvedText)}`,
);
check('tópicos longos mantêm um por linha', longBullets.improvedText.split('\n').length >= 3);

// --- vazio não inventa ---
check("objetivo vazio fica vazio", improveSectionLocally('objective', '').improvedText === '');
// --- expansão com fatos reais (bug: "Melhorar com IA" não crescia) ---
// Dados do João Pedro (joao-pedro-1.pdf): o objetivo de 5 palavras no
// Médio deve crescer até 60–90 usando SÓ fatos do currículo dele.
import type { ResumeContent } from '../shared/types.ts';

const JOAO: ResumeContent = {
  objective: 'Busco oportunidade como Jovem Aprendiz/Estagiário',
  summary:
    'Acostumado a trabalhar em equipe, lindando com conflitos e alta demanda.',
  experiences: [
    {
      role: 'Atendente',
      company: 'Subway',
      startDate: 'Mai/2026',
      endDate: 'Out/2026',
      current: false,
      location: 'Suzano, SP',
      bullets: [
        'Atendimento ao cliente e operação de caixa.',
        'Preparo de lanches e organização do salão.',
      ],
    },
    {
      role: 'Delivery Atendente',
      company: 'Obento do Japa',
      startDate: 'Out/2025',
      endDate: 'Jan/2026',
      current: false,
      location: 'Suzano, SP',
      bullets: ['Atendimento de pedidos e organização de entregas.'],
    },
    {
      role: 'Auxiliar Administrativo',
      company: 'Aristech',
      startDate: 'Jul/2024',
      endDate: 'Jan/2025',
      current: false,
      location: 'Suzano, SP',
      bullets: ['Atendimento a chamados e apoio administrativo.'],
    },
  ],
  education: [
    {
      degree: 'Ensino Médio Técnico em Administração',
      institution: 'Escola Luiz Bianconi',
      period: 'cursando - 2º ano',
    },
    { degree: 'Curso de Excel', institution: '', period: '40h' },
  ],
  skills: ['Excel', 'Pacote Office', 'Atendimento ao cliente'],
  languages: [],
  certifications: [],
  sectionOrder: ['objective', 'summary', 'experiences', 'skills', 'education'],
};

// Cada frase acrescentada pela expansão precisa citar um fato real do
// currículo (empresa, cargo, habilidade, formação ou tarefa dele).
const JOAO_FACTS = [
  'subway', 'obento', 'aristech', 'excel', 'pacote office',
  'administração', 'bianconi', 'atendente', 'auxiliar administrativo',
  'caixa', 'lanches', 'salão', 'pedidos', 'entregas', 'chamados',
];
function addedSentencesUseOnlyRealFacts(result: string, original: string): boolean {
  // Remove a frase original e o ponto que fecha ela antes da expansão.
  const added = result.replace(original, '').replace(/^\s*[.!?]\s*/, '').trim();
  if (!added) return true;
  const sentences = added.split(/(?<=[.!?])\s+/).filter(Boolean);
  return sentences.every((s) =>
    JOAO_FACTS.some((fact) => s.toLowerCase().includes(fact)),
  );
}

const joaoObjectiveMedio = improveSectionLocally(
  'objective',
  JOAO.objective,
  undefined,
  'medio',
  JOAO,
);
const joaoObjectiveWords = countWords(joaoObjectiveMedio.improvedText);
check(
  'objetivo João Pedro no Médio chega a 60–90 palavras',
  joaoObjectiveWords >= 60 && joaoObjectiveWords <= 90,
  `${joaoObjectiveWords} palavras: ${joaoObjectiveMedio.improvedText}`,
);
check(
  'objetivo João Pedro mantém a frase declarada',
  joaoObjectiveMedio.improvedText.startsWith(JOAO.objective),
  joaoObjectiveMedio.improvedText,
);
check(
  'objetivo João Pedro cita empresas reais dele',
  joaoObjectiveMedio.improvedText.includes('Subway') &&
    joaoObjectiveMedio.improvedText.includes('Aristech'),
  joaoObjectiveMedio.improvedText,
);
check(
  'objetivo João Pedro não inventa fatos',
  addedSentencesUseOnlyRealFacts(joaoObjectiveMedio.improvedText, JOAO.objective),
  joaoObjectiveMedio.improvedText,
);
check(
  'objetivo João Pedro fecha a frase original com ponto antes de expandir',
  joaoObjectiveMedio.improvedText.includes('Estagiário. Tenho'),
  joaoObjectiveMedio.improvedText,
);
check(
  'objetivo João Pedro diz que expandiu com dados ligados ao objetivo',
  joaoObjectiveMedio.notes.includes('ligadas ao seu objetivo'),
  joaoObjectiveMedio.notes,
);

const joaoSummaryMedio = improveSectionLocally(
  'summary',
  JOAO.summary,
  undefined,
  'medio',
  JOAO,
);
const joaoSummaryWords = countWords(joaoSummaryMedio.improvedText);
// O resumo NÃO é expandido sozinho: fica curto e avisa honestamente,
// indicando a expansão explícita ("Expandir com meus dados").
check(
  'resumo João Pedro no Médio NÃO é expandido sozinho',
  joaoSummaryWords < 60,
  `${joaoSummaryWords} palavras: ${joaoSummaryMedio.improvedText}`,
);
check(
  'resumo João Pedro não ganha empresas do currículo',
  !joaoSummaryMedio.improvedText.includes('Subway') &&
    !joaoSummaryMedio.improvedText.includes('Obento') &&
    !joaoSummaryMedio.improvedText.includes('Aristech'),
  joaoSummaryMedio.improvedText,
);
check(
  'resumo João Pedro avisa e indica "Expandir com meus dados"',
  joaoSummaryMedio.notes.includes('Expandir com meus dados'),
  joaoSummaryMedio.notes,
);
check(
  'resumo João Pedro não inventa fatos',
  addedSentencesUseOnlyRealFacts(joaoSummaryMedio.improvedText, JOAO.summary),
  joaoSummaryMedio.improvedText,
);

const joaoObjectiveCurto = improveSectionLocally(
  'objective',
  JOAO.objective,
  undefined,
  'curto',
  JOAO,
);
check(
  'objetivo João Pedro no Curto continua curto',
  countWords(joaoObjectiveCurto.improvedText) <= 40,
  `${countWords(joaoObjectiveCurto.improvedText)} palavras`,
);

// Tópicos NÃO são expandidos: completar tópico inventaria realizações.
const joaoBullets = improveSectionLocally(
  'bullets',
  'Atendimento ao cliente por telefone.\nOrganização de documentos e planilhas.',
  undefined,
  'medio',
  JOAO,
);
check(
  'tópicos João Pedro não são expandidos no Médio',
  countWords(joaoBullets.improvedText) <= 10,
  `${countWords(joaoBullets.improvedText)} palavras: ${joaoBullets.improvedText}`,
);
check(
  'tópicos João Pedro não ganham empresas do currículo',
  !joaoBullets.improvedText.includes('Subway') &&
    !joaoBullets.improvedText.includes('Aristech'),
  joaoBullets.improvedText,
);

// Sem dados suficientes, fica curto e avisa honestamente.
const JOAO_SPARSE: ResumeContent = {
  ...JOAO,
  experiences: [],
  skills: [],
  education: [],
};
const sparseObjective = improveSectionLocally(
  'objective',
  JOAO.objective,
  undefined,
  'medio',
  JOAO_SPARSE,
);
check(
  'objetivo sem dados fica curto no Médio',
  countWords(sparseObjective.improvedText) < 60,
  `${countWords(sparseObjective.improvedText)} palavras`,
);
check(
  'objetivo sem dados avisa que faltam dados ligados ao objetivo',
  sparseObjective.notes.includes('nenhuma experiência ou habilidade do currículo tem relação direta'),
  sparseObjective.notes,
);
check(
  'objetivo vazio com currículo continua vazio',
  improveSectionLocally('objective', '', undefined, 'medio', JOAO).improvedText === '',
);

check("resumo vazio fica vazio", improveSectionLocally('summary', '').improvedText === '');
check("tópicos vazios ficam vazios", improveSectionLocally('bullets', '').improvedText === '');

// --- Guilherme: objetivo de estágio em TI só aceita fatos de TI ---
const GUILHERME: ResumeContent = {
  objective: 'Em busca de oportunidade de estágio na área de TI.',
  summary: '',
  experiences: [
    {
      role: 'Assistente de Operações e dados',
      company: 'B4B Imports',
      startDate: '2025',
      endDate: 'Atual',
      current: true,
      location: 'Suzano, SP',
      bullets: [
        'Dashboards em Power BI e ERP Bling.',
        'Anúncios em Mercado Livre, Magazine Luiza e Shopee.',
      ],
    },
    {
      role: 'Assistente técnico',
      company: 'Sniper Segurança e Serviços',
      startDate: 'Fev/2025',
      endDate: 'Jul/2025',
      current: false,
      location: 'Suzano, SP',
      bullets: ['Suporte a software e hardware.'],
    },
    {
      role: 'Assistente administrativo',
      company: 'Nadir',
      startDate: 'Ago/2022',
      endDate: 'Jul/2024',
      current: false,
      location: 'Suzano, SP',
      bullets: ['Rotinas administrativas e atendimento interno.'],
    },
  ],
  education: [
    {
      degree: 'Análise e Desenvolvimento de Sistemas',
      institution: 'UMC',
      period: '2024 - cursando',
    },
  ],
  skills: ['Power BI', 'Excel', 'Suporte técnico'],
  languages: [],
  certifications: [],
  sectionOrder: ['objective', 'summary', 'experiences', 'skills', 'education'],
};

const guiObjective = improveSectionLocally(
  'objective',
  GUILHERME.objective,
  undefined,
  'medio',
  GUILHERME,
);
check(
  'objetivo TI do Guilherme cita Sniper (suporte técnico)',
  guiObjective.improvedText.includes('Sniper'),
  guiObjective.improvedText,
);
check(
  'objetivo TI do Guilherme cita B4B ou Power BI',
  guiObjective.improvedText.includes('B4B') ||
    guiObjective.improvedText.includes('Power BI'),
  guiObjective.improvedText,
);
check(
  'objetivo TI do Guilherme cita a faculdade (ADS/UMC)',
  guiObjective.improvedText.includes('UMC') ||
    guiObjective.improvedText.includes('Análise e Desenvolvimento de Sistemas'),
  guiObjective.improvedText,
);
check(
  'objetivo TI do Guilherme NÃO cita Nadir (área administrativa)',
  !guiObjective.improvedText.includes('Nadir'),
  guiObjective.improvedText,
);

// --- objetivo de TI com o currículo do João Pedro: nada de lanchonete ---
const tiWithJoao = improveSectionLocally(
  'objective',
  'Em busca de oportunidade de estágio na área de TI.',
  undefined,
  'medio',
  JOAO,
);
check(
  'objetivo TI com currículo do João Pedro fica curto',
  countWords(tiWithJoao.improvedText) < 60,
  `${countWords(tiWithJoao.improvedText)} palavras: ${tiWithJoao.improvedText}`,
);
check(
  'objetivo TI não traz Subway/Obento/Aristech',
  !tiWithJoao.improvedText.includes('Subway') &&
    !tiWithJoao.improvedText.includes('Obento') &&
    !tiWithJoao.improvedText.includes('Aristech'),
  tiWithJoao.improvedText,
);
check(
  'objetivo TI não traz tarefas de cozinha/lanchonete',
  !tiWithJoao.improvedText.toLowerCase().includes('lanche') &&
    !tiWithJoao.improvedText.toLowerCase().includes('caixa') &&
    !tiWithJoao.improvedText.toLowerCase().includes('salão'),
  tiWithJoao.improvedText,
);
check(
  'objetivo TI com currículo alheio avisa honestamente',
  tiWithJoao.notes.includes('não bastaram') ||
    tiWithJoao.notes.includes('nenhuma experiência'),
  tiWithJoao.notes,
);

// --- cargo sênior não entra em objetivo de Jovem Aprendiz ---
const JOAO_SENIOR: ResumeContent = {
  ...JOAO,
  experiences: [
    {
      role: 'Gerente de Loja',
      company: 'Mercado Bom Preço',
      startDate: 'Jan/2025',
      endDate: 'Atual',
      current: true,
      location: 'Suzano, SP',
      bullets: ['Liderança de equipe de 10 vendedores.', 'Gestão de metas e escala.'],
    },
    ...JOAO.experiences,
  ],
};
const seniorObjective = improveSectionLocally(
  'objective',
  JOAO.objective,
  undefined,
  'medio',
  JOAO_SENIOR,
);
check(
  'objetivo Jovem Aprendiz não traz cargo sênior',
  !seniorObjective.improvedText.includes('Gerente') &&
    !seniorObjective.improvedText.includes('Mercado Bom Preço'),
  seniorObjective.improvedText,
);
check(
  'objetivo Jovem Aprendiz não afirma liderança/gestão',
  !seniorObjective.improvedText.toLowerCase().includes('liderança') &&
    !seniorObjective.improvedText.toLowerCase().includes('gestão de metas'),
  seniorObjective.improvedText,
);

// --- expansão explícita: só resumo, com prévia, só fatos ligados ---
const expandSummary = expandSectionWithFacts('summary', JOAO.summary, 'medio', JOAO);
check(
  'expandir resumo retorna frases acrescentadas',
  expandSummary.canExpand && expandSummary.addedSentences.length > 0,
  JSON.stringify(expandSummary.addedSentences),
);
check(
  'expandir resumo só usa fatos reais do currículo',
  expandSummary.addedSentences.every((s) =>
    JOAO_FACTS.some((f) => s.toLowerCase().includes(f)),
  ),
  JSON.stringify(expandSummary.addedSentences),
);
check(
  'expandir objetivo é recusado',
  expandSectionWithFacts('objective', JOAO.objective, 'medio', JOAO).canExpand === false,
);
check(
  'expandir tópicos é recusado',
  expandSectionWithFacts('bullets', 'Atendimento ao cliente.', 'medio', JOAO).canExpand === false,
);
const expandTiJoao = expandSectionWithFacts('summary', JOAO.summary, 'medio', {
  ...JOAO,
  objective: 'Em busca de oportunidade de estágio na área de TI.',
});
check(
  'expandir resumo para TI não traz fatos de lanchonete',
  expandTiJoao.addedSentences.every(
    (s) => !/subway|obento|aristech|lanche|salão/i.test(s),
  ),
  JSON.stringify(expandTiJoao.addedSentences),
);

// --- sem mistura de currículos ---
const crossResume = improveSectionLocally(
  'objective',
  GUILHERME.objective,
  undefined,
  'medio',
  JOAO,
);
check(
  'objetivo do Guilherme com currículo do João não traz empresas do João',
  !crossResume.improvedText.includes('Subway') &&
    !crossResume.improvedText.includes('Obento') &&
    !crossResume.improvedText.includes('Aristech') &&
    !crossResume.improvedText.includes('Bianconi'),
  crossResume.improvedText,
);

// --- guarda determinística (sanitizeGeneratedText) ---
const guardTi = sanitizeGeneratedText({
  original: 'Em busca de oportunidade de estágio na área de TI.',
  generated:
    'Em busca de oportunidade de estágio na área de TI. Tenho experiência como Atendente na Subway, com preparo de lanches. Também atuei com suporte técnico na Sniper.',
  goalText: 'Em busca de oportunidade de estágio na área de TI.',
  content: GUILHERME,
});
check(
  'guarda descarta frase de outra área',
  !guardTi.text.includes('Subway') && !guardTi.text.toLowerCase().includes('lanche'),
  guardTi.text,
);
check(
  'guarda mantém frase ligada ao objetivo',
  guardTi.text.includes('Sniper'),
  guardTi.text,
);
check('guarda conta o que removeu', guardTi.removed >= 1, `removed=${guardTi.removed}`);

const guardInvented = sanitizeGeneratedText({
  original: 'Em busca de oportunidade de estágio na área de TI.',
  generated:
    'Em busca de oportunidade de estágio na área de TI. Trabalhei na Google e aumentei as vendas em 40%.',
  goalText: 'Em busca de oportunidade de estágio na área de TI.',
  content: GUILHERME,
});
check(
  'guarda descarta empresa inventada',
  !guardInvented.text.includes('Google'),
  guardInvented.text,
);
check(
  'guarda descarta métrica inventada',
  !guardInvented.text.includes('40%'),
  guardInvented.text,
);

const guardDup = sanitizeGeneratedText({
  original: 'Busco oportunidade como Jovem Aprendiz.',
  generated:
    'Busco oportunidade como Jovem Aprendiz. Tenho experiência como Atendente na Subway. Tenho experiência como Atendente na Subway.',
  goalText: 'Busco oportunidade como Jovem Aprendiz.',
  content: JOAO,
});
check(
  'guarda remove frase repetida',
  guardDup.text.split('Tenho experiência como Atendente na Subway').length - 1 === 1,
  guardDup.text,
);

// --- qualidade: sem repetição, sem frase genérica vazia, com ponto final ---
const joaoQuality = qualityIssues(joaoObjectiveMedio.improvedText);
check(
  'objetivo expandido do João não tem problema de qualidade',
  joaoQuality.length === 0,
  joaoQuality.join('; '),
);
check(
  'objetivo expandido do João não tem frase genérica vazia',
  findGenericFillers(joaoObjectiveMedio.improvedText).length === 0,
  joaoObjectiveMedio.improvedText,
);
const guiQuality = qualityIssues(guiObjective.improvedText);
check(
  'objetivo TI do Guilherme não tem problema de qualidade',
  guiQuality.length === 0,
  guiQuality.join('; '),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
