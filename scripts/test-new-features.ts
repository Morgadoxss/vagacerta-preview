/**
 * Testes das 3 features novas (alertas por e-mail, treino de entrevista,
 * candidatura por e-mail). Rode com: npx tsx scripts/test-new-features.ts
 * Sai com código 1 se algum teste falhar.
 */
import { jobMatchesAlert, parseSalaryMin } from '../shared/jobFilters.js';
import {
  buildEmailSubject,
  buildMailtoLink,
  extractApplicationEmail,
  isValidEmail,
} from '../shared/emailApply.js';
import {
  evaluateAnswerLocally,
  generateInterviewPrepLocal,
  sanitizeInterviewPrep,
} from '../shared/interviewPrep.js';
import { isAlertEmailConfigured } from '../server/auth.js';
import type { ResumeContent } from '../shared/types.js';

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) {
    passed++;
    console.log(`  ok — ${name}`);
  } else {
    failed++;
    console.log(`  FALHOU — ${name}`, extra ?? '');
  }
}

const guilhermeResume: ResumeContent = {
  objective: 'Estágio em TI',
  summary: 'Estudante de ADS na UMC, com experiência administrativa e suporte técnico.',
  experiences: [
    {
      id: 'e1',
      role: 'Assistente de Operações e dados',
      company: 'B4B Imports',
      location: 'Suzano, SP',
      startDate: '08/2025',
      endDate: '',
      current: true,
      bullets: [
        'Criei dashboards em Power BI para análise de vendas.',
        'Cadastrei produtos e gerenciei anúncios no Mercado Livre.',
      ],
    },
    {
      id: 'e2',
      role: 'Assistente Técnico',
      company: 'Sniper Segurança e Serviços',
      location: 'Suzano, SP',
      startDate: '02/2025',
      endDate: '07/2025',
      current: false,
      bullets: [
        'Prestei suporte técnico de software e hardware para clientes.',
      ],
    },
    {
      id: 'e3',
      role: 'Assistente Administrativo',
      company: 'Nadir',
      location: 'Suzano, SP',
      startDate: '08/2022',
      endDate: '07/2024',
      current: false,
      bullets: ['Elaborei relatórios e planilhas de controle administrativo.'],
    },
  ],
  education: [
    {
      id: 'ed1',
      degree: 'Análise e Desenvolvimento de Sistemas',
      institution: 'UMC',
      period: '08/2024 – em curso',
    },
  ],
  skills: ['Excel', 'Power BI', 'ERP Bling', 'Suporte técnico'],
  languages: [],
  certifications: [],
  sectionOrder: ['experiences', 'education', 'skills'],
};

console.log('— jobMatchesAlert / parseSalaryMin');
check('salário "R$ 2.000 – R$ 3.000" => 2000', parseSalaryMin('R$ 2.000 – R$ 3.000') === 2000);
check('salário indefinido => 0', parseSalaryMin(undefined) === 0);
const jobTI = {
  title: 'Estagiário(a) de Tecnologia da Informação (TI)',
  company: 'CONNECTMAX TELECOM',
  description: 'Suporte aos usuários, Excel e Power BI, atendimento interno.',
  location: 'Mogi das Cruzes, SP',
  workMode: 'Presencial',
  salary: 'R$ 2.000',
};
check(
  'vaga TI casa com alerta estágio TI / Mogi',
  jobMatchesAlert(jobTI, { query: 'estágio TI', location: 'Mogi das Cruzes', minSalary: 0 }),
);
check(
  'vaga TI NÃO casa com alerta de outra área',
  !jobMatchesAlert(jobTI, { query: 'enfermagem', location: '', minSalary: 0 }),
);
check(
  'salário mínimo acima do da vaga rejeita',
  !jobMatchesAlert(jobTI, { query: 'estágio TI', location: '', minSalary: 2500 }),
);
check(
  'salário mínimo abaixo do da vaga aceita',
  jobMatchesAlert(jobTI, { query: 'estágio TI', location: '', minSalary: 1500 }),
);
check(
  'vaga remota vale para qualquer cidade',
  jobMatchesAlert(
    { ...jobTI, workMode: 'Remoto', location: 'Brasil' },
    { query: 'estágio TI', location: 'Suzano', minSalary: 0 },
  ),
);
check(
  'vaga presencial de outra cidade NÃO casa',
  !jobMatchesAlert(
    { ...jobTI, location: 'Salvador, BA' },
    { query: 'estágio TI', location: 'Mogi das Cruzes', minSalary: 0 },
  ),
);

console.log('— emailApply');
check(
  'extrai e-mail da descrição',
  extractApplicationEmail('Envie seu currículo para recrutamento@empresa.com.br até sexta.') ===
    'recrutamento@empresa.com.br',
);
check('sem e-mail na descrição => vazio', extractApplicationEmail('Vaga sem e-mail aqui.') === '');
check(
  'ignora e-mail de exemplo',
  extractApplicationEmail('Fale com contato@exemplo.com.br') === '',
);
check('isValidEmail aceita válido', isValidEmail('rh@empresa.com.br'));
check('isValidEmail rejeita inválido', !isValidEmail('nao-e-email'));
check(
  'assunto da candidatura',
  buildEmailSubject('Estágio TI', 'Guilherme Broggio de Sousa') ===
    'Candidatura – Estágio TI – Guilherme Broggio de Sousa',
);
const mailto = buildMailtoLink('rh@empresa.com.br', 'Candidatura – Estágio TI – Guilherme', 'Olá!');
check('mailto começa certo', mailto.startsWith('mailto:rh@empresa.com.br?'));
check('mailto codifica o assunto', mailto.includes('subject=Candidatura'));

console.log('— interviewPrep (local)');
const job = {
  title: 'Estagiário(a) de Tecnologia da Informação (TI)',
  company: 'CONNECTMAX TELECOM',
  description:
    'Atuar no suporte aos usuários, manutenção de computadores, Excel e Power BI para relatórios, atendimento interno e organização de chamados.',
  location: 'Mogi das Cruzes, SP',
  workMode: 'Presencial',
};
const prep = generateInterviewPrepLocal(job, guilhermeResume);
check('5 a 8 perguntas', prep.questions.length >= 5 && prep.questions.length <= 8, prep.questions.length);
check(
  'tem pergunta sobre a empresa',
  prep.questions.some((q) => q.category === 'empresa'),
);
check(
  'tem pergunta comportamental com experiência real',
  prep.questions.some(
    (q) =>
      q.category === 'comportamental' &&
      (q.experienceRef?.company === 'Sniper Segurança e Serviços' ||
        q.experienceRef?.company === 'Nadir' ||
        q.experienceRef?.company === 'B4B Imports'),
  ),
);
check(
  'nenhuma pergunta cita empresa que não está na vaga nem no currículo',
  prep.questions.every((q) => {
    const known = ['CONNECTMAX', 'B4B', 'Sniper', 'Nadir'];
    const mentioned = known.filter((c) => q.question.includes(c));
    return mentioned.length > 0 || q.category === 'tecnica' || q.category === 'vaga';
  }),
);
check('dicas existem', prep.tips.length >= 3);
check('perguntas para o entrevistador existem', prep.candidateQuestions.length >= 3);
check('motor local', prep.engine === 'local');

const qStar = prep.questions.find((q) => q.category === 'comportamental')!;
const goodAnswer =
  'Na Sniper, a situação era um cliente com o sistema fora do ar na véspera de uma entrega. Minha tarefa era restabelecer o atendimento. Eu fiz o diagnóstico, reinstalei o software e testei com o cliente. O resultado foi o sistema de volta em 2 horas e o cliente conseguiu entregar no prazo. Aprendi a priorizar o que trava a operação.';
const good = evaluateAnswerLocally(qStar, goodAnswer, job);
check('resposta STAR boa pontua alto', good.score >= 70, good.score);
check('resposta STAR tem pontos fortes', good.strengths.length > 0);
check('resposta STAR tem modelo de resposta', good.modelOutline.includes('Resultado'));
const bad = evaluateAnswerLocally(qStar, 'sei lá, acho que foi bom.', job);
check('resposta fraca pontua baixo', bad.score < 50, bad.score);
check('resposta fraca tem o que melhorar', bad.improvements.length > 0);

const geminiLike = {
  questions: [
    { category: 'empresa', question: 'Por que quer trabalhar na CONNECTMAX?', hint: 'Pesquise a empresa.' },
    { category: 'vaga', question: 'Como você usaria o Excel nessa vaga?', hint: 'Cite um exemplo.' },
    { category: 'comportamental', question: 'Conte um desafio que você superou.', hint: 'Use o STAR.' },
    { category: 'comportamental', question: 'Conte um desafio que você superou.', hint: 'Use o STAR.' },
    { category: 'tecnica', question: 'O que você sabe de Power BI?', hint: 'Cite um uso real.' },
  ],
  tips: ['Use o STAR.'],
  candidateQuestions: ['Como é o dia a dia?'],
};
const sanitized = sanitizeInterviewPrep(geminiLike, job, guilhermeResume);
check('sanitiza tira pergunta duplicada', sanitized.questions.length === 4, sanitized.questions.length);
check('sanitizado marca motor gemini', sanitized.engine === 'gemini');
const badGemini = sanitizeInterviewPrep({ questions: [{ category: 'x', question: 'oi' }] }, job, guilhermeResume);
check('resposta inválida do Gemini usa o gerador local', badGemini.engine === 'local');

console.log('— isAlertEmailConfigured (servidor)');
check(
  'com SENDGRID_API_KEY => true',
  isAlertEmailConfigured({ SENDGRID_API_KEY: 'SG.x', NODE_ENV: 'production' }),
);
check(
  'produção sem SendGrid => false',
  !isAlertEmailConfigured({ NODE_ENV: 'production' }),
);
check(
  'desenvolvimento com SMTP => true',
  isAlertEmailConfigured({
    NODE_ENV: 'development',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_USER: 'a@b.com',
    SMTP_PASS: 'x',
  }),
);

console.log(`\n${passed} ok, ${failed} falhou(aram).`);
if (failed > 0) process.exit(1);
