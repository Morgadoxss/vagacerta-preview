/**
 * Coerência da IA em TODOS os pontos do site (não só o objetivo):
 * Adaptar currículo, parse do PDF, análise ATS, treino de entrevista e
 * carta de apresentação — só fatos reais do currículo da própria pessoa,
 * só o que fizer sentido com o contexto declarado (cargo/área/nível),
 * nada inventado, nada de outra área sem relação, nada que suba o nível
 * declarado. E padrão alto de qualidade: sem repetição, sem frase
 * genérica vazia.
 *
 * Uso: npx tsx scripts/test-ai-coherence.mts
 */
import {
  adaptResumeLocally,
  generateCoverLetterLocally,
  sanitizeAdaptedOutput,
} from '../shared/localEngine.ts';
import {
  findGenericFillers,
  qualityIssues,
  sanitizeAnalysisFeedback,
  sanitizeGeneratedText,
  sanitizeParsedAgainstSource,
} from '../shared/relevance.ts';
import { sanitizeInterviewPrep } from '../shared/interviewPrep.ts';
import type { JobInput, ResumeContent } from '../shared/types.ts';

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

const GUILHERME: ResumeContent = {
  objective: 'Em busca de oportunidade de estágio na área de TI.',
  summary: 'Estudante de ADS com experiência em suporte técnico.',
  experiences: [
    {
      role: 'Assistente de Operações e dados',
      company: 'B4B Imports',
      startDate: '2025',
      endDate: 'Atual',
      current: true,
      location: 'Suzano, SP',
      bullets: ['Dashboards em Power BI e ERP Bling.'],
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

const TI_JOB: JobInput = {
  title: 'Estagiário de TI',
  company: 'CONNECTMAX',
  location: 'Mogi das Cruzes, SP',
  workMode: 'Presencial',
  description:
    'Vaga de estágio em TI com suporte a usuários, manutenção de computadores e redes.',
  language: 'pt-BR',
  tone: 'tecnico',
};

// --- Adaptar currículo: a guarda limpa o que o modelo inventou ---
const adaptedBad = {
  tailoredSummary:
    'Estagiário de TI com experiência em suporte técnico na Sniper. Também atuei como Atendente na Subway, com preparo de lanches.',
  tailoredSkills: ['Power BI', 'Excel', 'SAP', 'Suporte técnico'],
  tailoredExperiences: [
    {
      ...GUILHERME.experiences[1],
      bullets: [
        'Suporte a software e hardware.',
        'Aumentei a eficiência do setor em 45% com automações.',
      ],
    },
  ],
  matchedKeywords: ['suporte técnico', 'power bi', 'sap', 'liderança de equipe'],
  changesSummary: ['Resumo ajustado para a vaga de TI.'],
  interviewTips: ['Fale da sua experiência na Sniper.'],
};
const cleanedAdapt = sanitizeAdaptedOutput(GUILHERME, adaptedBad, TI_JOB);
check(
  'adapt: resumo sem frase de outra área',
  !cleanedAdapt.tailoredContent.summary.includes('Subway') &&
    !cleanedAdapt.tailoredContent.summary.toLowerCase().includes('lanche'),
  cleanedAdapt.tailoredContent.summary,
);
check(
  'adapt: resumo mantém frase de TI',
  cleanedAdapt.tailoredContent.summary.includes('Sniper'),
  cleanedAdapt.tailoredContent.summary,
);
const adaptedBullets = cleanedAdapt.tailoredContent.experiences
  .flatMap((e) => e.bullets)
  .join(' ');
check(
  'adapt: bullet com métrica inventada sai',
  !adaptedBullets.includes('45%'),
  adaptedBullets,
);
check(
  'adapt: bullet real fica',
  adaptedBullets.includes('Suporte a software'),
  adaptedBullets,
);
check(
  'adapt: matchedKeywords só com termos do currículo',
  !cleanedAdapt.matchedKeywords.includes('sap') &&
    !cleanedAdapt.matchedKeywords.includes('liderança de equipe') &&
    cleanedAdapt.matchedKeywords.includes('suporte técnico'),
  JSON.stringify(cleanedAdapt.matchedKeywords),
);
check(
  'adapt: skills só do currículo original',
  cleanedAdapt.tailoredContent.skills.every((s) => GUILHERME.skills.includes(s)),
  JSON.stringify(cleanedAdapt.tailoredContent.skills),
);

// --- Adapt local: o tom não infla o nível de quem é de entrada ---
const adaptedLocal = adaptResumeLocally(GUILHERME, TI_JOB);
check(
  'adapt local: tom de entrada não chama de Especialista',
  !adaptedLocal.tailoredContent.summary.includes('Especialista') &&
    !adaptedLocal.tailoredContent.summary.includes('estratégica'),
  adaptedLocal.tailoredContent.summary,
);
check(
  'adapt local: tom de entrada usa "Candidato(a) à vaga"',
  adaptedLocal.tailoredContent.summary.includes('Candidato(a) à vaga'),
  adaptedLocal.tailoredContent.summary,
);
check(
  'adapt local: dicas não inventam requisito quando a vaga não tem descrição',
  (() => {
    const noDesc = adaptResumeLocally(GUILHERME, { ...TI_JOB, description: '' });
    const tips = (noDesc.interviewTips ?? []).join(' ');
    return !tips.includes('A vaga valoriza');
  })(),
  JSON.stringify(adaptedLocal.interviewTips),
);

// --- Parse: o que o modelo devolve precisa constar no texto-fonte ---
const SOURCE_TEXT = `Guilherme Broggio de Sousa. Em busca de oportunidade de estágio na área de TI.
Assistente técnico na Sniper Segurança e Serviços, de fevereiro a julho de 2025, com suporte a software e hardware.
Análise e Desenvolvimento de Sistemas na UMC, cursando desde 2024.
Habilidades: Power BI, Excel, Suporte técnico.`;
const cleanedParse = sanitizeParsedAgainstSource(
  {
    contact: { fullName: 'Guilherme Broggio de Sousa', email: 'guibroggio@gmail.com' },
    content: {
      objective: 'Em busca de oportunidade de estágio na área de TI.',
      summary: 'Profissional com experiência em suporte técnico.',
      experiences: [
        {
          role: 'Assistente técnico',
          company: 'Sniper Segurança e Serviços',
          startDate: 'Fev/2025',
          endDate: 'Jul/2025',
          current: false,
          bullets: ['Suporte a software e hardware.'],
        },
        {
          role: 'Gerente de Projetos',
          company: 'Google',
          startDate: '2024',
          endDate: '2025',
          current: false,
          bullets: ['Liderei 20 projetos.'],
        },
      ],
      education: [
        {
          degree: 'Análise e Desenvolvimento de Sistemas',
          institution: 'UMC',
          period: '2024 - cursando',
        },
      ],
      skills: ['Power BI', 'Excel', 'SAP', 'Kotlin'],
      languages: [],
      certifications: [],
    },
  },
  SOURCE_TEXT,
);
check(
  'parse: empresa inventada sai (com a experiência inteira)',
  !(cleanedParse.content.experiences ?? []).some((e) => e.company === 'Google'),
  JSON.stringify(cleanedParse.content.experiences),
);
check(
  'parse: experiência real fica',
  (cleanedParse.content.experiences ?? []).some(
    (e) => e.company === 'Sniper Segurança e Serviços',
  ),
);
check(
  'parse: habilidade inventada sai',
  !(cleanedParse.content.skills ?? []).includes('SAP') &&
    !(cleanedParse.content.skills ?? []).includes('Kotlin'),
  JSON.stringify(cleanedParse.content.skills),
);
check(
  'parse: habilidade real fica',
  (cleanedParse.content.skills ?? []).includes('Power BI'),
);

// --- Análise ATS: sem ponto forte inventado nem sugestão contraditória ---
const cleanedAnalysis = sanitizeAnalysisFeedback(
  [
    'Experiência em suporte técnico na Sniper.',
    'Aumentou as vendas em 40% na Google.',
  ],
  [
    {
      title: 'Falta Excel',
      reason: 'O currículo não menciona Excel.',
      actionText: 'Adicione Excel às habilidades.',
    },
    {
      title: 'Fortalecer resumo',
      reason: 'O resumo pode ser mais específico.',
      actionText: 'Detalhe suas entregas no resumo.',
    },
  ],
  GUILHERME,
);
check(
  'análise: ponto forte com métrica/empresa inventada sai',
  !cleanedAnalysis.strengths.some((s) => s.includes('Google') || s.includes('40%')),
  JSON.stringify(cleanedAnalysis.strengths),
);
check(
  'análise: ponto forte real fica',
  cleanedAnalysis.strengths.some((s) => s.includes('Sniper')),
);
check(
  'análise: sugestão que contradiz o currículo sai',
  !cleanedAnalysis.suggestions.some((s) => s.title === 'Falta Excel'),
  JSON.stringify(cleanedAnalysis.suggestions),
);
check(
  'análise: sugestão válida fica',
  cleanedAnalysis.suggestions.some((s) => s.title === 'Fortalecer resumo'),
);

// --- Treino de entrevista: pergunta/dica com empresa desconhecida sai ---
const prep = sanitizeInterviewPrep(
  {
    questions: [
      {
        category: 'empresa',
        question: 'Por que você quer trabalhar na CONNECTMAX?',
        hint: 'Mostre que conhece a empresa.',
      },
      {
        category: 'empresa',
        question: 'Como foi sua experiência na Google?',
        hint: 'Fale de um projeto real.',
      },
      {
        category: 'vaga',
        question: 'O que você sabe sobre suporte técnico?',
        hint: 'Use um exemplo real.',
      },
      {
        category: 'comportamental',
        question: 'Conte uma situação difícil que você resolveu.',
        hint: 'Use o método STAR.',
      },
    ],
    tips: [
      'Pesquise a CONNECTMAX antes da entrevista.',
      'Fale da sua passagem pela Google.',
    ],
    candidateQuestions: ['Como é o dia a dia dessa vaga?'],
  },
  TI_JOB,
  GUILHERME,
);
check(
  'entrevista: pergunta citando empresa desconhecida sai',
  !prep.questions.some((q) => q.question.includes('Google')),
  JSON.stringify(prep.questions.map((q) => q.question)),
);
check(
  'entrevista: pergunta sobre a vaga fica',
  prep.questions.some((q) => q.question.includes('CONNECTMAX')),
);
check(
  'entrevista: mantém ao menos 3 perguntas com uma de empresa',
  prep.questions.length >= 3 && prep.questions.some((q) => q.category === 'empresa'),
  `${prep.questions.length} perguntas`,
);
check(
  'entrevista: dica citando empresa desconhecida sai',
  !prep.tips.some((t) => t.includes('Google')),
  JSON.stringify(prep.tips),
);

// --- Carta: a guarda limpa frase sênior de outra área ---
const letterGuard = sanitizeGeneratedText({
  original: `${GUILHERME.summary} ${GUILHERME.objective} ${TI_JOB.description}`,
  generated:
    'Prezada equipe da CONNECTMAX, tenho interesse na vaga de Estagiário de TI. Tenho experiência em suporte técnico na Sniper. Também atuei como Gerente de Loja na Mercado Bom Preço, liderando 10 vendedores. Fico à disposição para conversarmos.',
  goalText: TI_JOB.title,
  content: GUILHERME,
  allowedPhrases: [TI_JOB.title, TI_JOB.company],
});
check(
  'carta: frase com cargo sênior de outra área sai',
  !letterGuard.text.includes('Gerente de Loja'),
  letterGuard.text,
);
check('carta: frase de TI fica', letterGuard.text.includes('Sniper'), letterGuard.text);

// --- Carta local: sem frase genérica vazia, só empresas reais ---
const letter = generateCoverLetterLocally(GUILHERME, TI_JOB, 'formal');
check(
  'carta local: não tem frase genérica vazia',
  findGenericFillers(letter.body).length === 0,
  letter.body,
);
check(
  'carta local: só cita empresas reais',
  !/Google|Mercado Bom Preço/.test(letter.body),
  letter.body,
);
check(
  'carta local: cita a empresa da vaga ou a experiência real',
  letter.body.includes('CONNECTMAX') || letter.body.includes('Sniper'),
  letter.body,
);
// A assinatura "[Seu Nome]" é um espaço reservado, não prosa — a
// qualidade é conferida no corpo da carta, que termina com ponto.
const letterProse = letter.body.replace(/\n+Atenciosamente,\n\[Seu Nome\]\s*$/, '');
check(
  'carta local: sem problema de qualidade',
  qualityIssues(letterProse).length === 0,
  qualityIssues(letterProse).join('; '),
);

console.log(`\nResultado: ${passed} passaram, ${failed} falharam`);
if (failed > 0) {
  console.log('Falhas:', failures.join('; '));
  process.exit(1);
}
