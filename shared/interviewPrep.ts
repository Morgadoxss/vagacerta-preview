/**
 * Treino para entrevista (cliente e navegador).
 *
 * As perguntas são montadas SÓ com o que existe de verdade: a descrição
 * da vaga, o nome da empresa e o currículo real do candidato. Nada de
 * fato inventado sobre a empresa (quando a informação é pouca, a pergunta
 * pede que o candidato pesquise, em vez de afirmar algo) e nada de
 * experiência inventada (as perguntas comportamentais citam as empresas e
 * os cargos que já estão no currículo). Qualidade antes de velocidade:
 * a geração mostra as etapas do raciocínio ("preparando seu treino…").
 */
import type { ResumeContent } from './types.js';
import { extractKeywords } from './localEngine.js';
import { normalizeText } from './jobFilters.js';
import { mentionsUnknownCompany } from './relevance.js';

export type InterviewQuestionCategory =
  | 'empresa'
  | 'vaga'
  | 'comportamental'
  | 'tecnica';

export interface InterviewQuestion {
  id: string;
  category: InterviewQuestionCategory;
  question: string;
  /** Dica de como responder, sem escrever a resposta pelo candidato. */
  hint: string;
  /** Empresa/cargo reais do currículo que inspiraram a pergunta, se houver. */
  experienceRef?: { company: string; role: string };
}

export interface InterviewPrep {
  jobTitle: string;
  company: string;
  questions: InterviewQuestion[];
  tips: string[];
  candidateQuestions: string[];
  engine: 'local' | 'gemini';
}

export interface InterviewFeedback {
  score: number;
  strengths: string[];
  improvements: string[];
  modelOutline: string;
}

export interface InterviewJobInput {
  title: string;
  company: string;
  description: string;
  location?: string;
  workMode?: string;
}

const CATEGORY_LABELS: Record<InterviewQuestionCategory, string> = {
  empresa: 'Sobre a empresa',
  vaga: 'Sobre a vaga',
  comportamental: 'Comportamental',
  tecnica: 'Técnica / prática',
};

export function interviewCategoryLabel(
  category: InterviewQuestionCategory,
): string {
  return CATEGORY_LABELS[category];
}

/** Palavras genéricas demais para virar pergunta sobre requisito. */
const GENERIC_KEYWORDS = new Set([
  'experiencia',
  'empresa',
  'vaga',
  'trabalho',
  'equipe',
  'area',
  'atividades',
  'requisitos',
  'beneficios',
  'salario',
  'horario',
  'disponibilidade',
  'proatividade',
  'comunicacao',
  'organizacao',
  'responsavel',
  'rotina',
  'apoio',
  'auxilio',
  'controle',
]);

function firstBulletText(exp: ResumeContent['experiences'][number]): string {
  return (exp.bullets?.[0] ?? '').trim();
}

function cleanSentence(text: string): string {
  const t = (text || '').trim().replace(/\s+/g, ' ');
  return t.length > 160 ? `${t.slice(0, 157)}…` : t;
}

/**
 * Gera o treino no navegador, sem IA externa: 5 a 8 perguntas misturando
 * empresa, vaga, comportamento e prática, todas ancoradas na vaga e no
 * currículo real.
 */
export function generateInterviewPrepLocal(
  job: InterviewJobInput,
  resume: ResumeContent,
): InterviewPrep {
  const company = job.company.trim() || 'a empresa';
  const title = job.title.trim() || 'a vaga';
  const questions: InterviewQuestion[] = [];
  let n = 0;
  const push = (
    category: InterviewQuestionCategory,
    question: string,
    hint: string,
    experienceRef?: { company: string; role: string },
  ) => {
    questions.push({ id: `q-${++n}`, category, question, hint, experienceRef });
  };

  // --- Sobre a empresa (só o que a vaga diz; o resto é pesquisa) -------
  push(
    'empresa',
    `Por que você quer trabalhar na ${company}?`,
    'Pesquise antes da entrevista: o que a empresa faz, onde atua e o que te chamou atenção nesta vaga. Fale do que você viu na descrição da vaga — não invente dados sobre a empresa.',
  );
  push(
    'empresa',
    `O que você já sabe sobre a ${company}?`,
    'Vale citar o que está na descrição da vaga e o que você pesquisou no site ou no LinkedIn da empresa. Se souber pouco, diga o que vai pesquisar antes da entrevista.',
  );

  // --- Sobre a vaga (requisitos reais da descrição) ----------------------
  const jobKeywords = extractKeywords(
    `${job.title}\n${job.description}`,
    12,
  ).filter((kw) => kw.length >= 3 && !GENERIC_KEYWORDS.has(normalizeText(kw)));
  const resumeText = normalizeText(
    [
      resume.summary,
      ...resume.experiences.flatMap((e) => [e.role, e.company, ...e.bullets]),
      ...resume.skills,
    ].join(' '),
  );
  for (const kw of jobKeywords.slice(0, 2)) {
    const hasIt = resumeText.includes(normalizeText(kw));
    push(
      'vaga',
      `A vaga pede ${kw}. Como você já usou ${kw} no seu trabalho ou na faculdade?`,
      hasIt
        ? 'Você tem isso no currículo — conte um exemplo real, com o que você fez e o resultado.'
        : 'Se ainda não usou, diga como aprenderia rápido e o que você já fez de parecido.',
    );
  }
  push(
    'vaga',
    `Por que você é a pessoa certa para ${title}?`,
    'Ligue 2 ou 3 pontos do seu currículo aos requisitos da vaga, sem decorar: fale do que você realmente fez.',
  );

  // --- Comportamental (experiências reais do currículo) ------------------
  const exps = resume.experiences.slice(0, 2);
  for (const exp of exps) {
    const bullet = firstBulletText(exp);
    push(
      'comportamental',
      `Conte uma situação na ${exp.company} em que você precisou resolver um problema no trabalho. O que você fez e qual foi o resultado?`,
      bullet
        ? `Você pode contar essa: ${cleanSentence(bullet)} — use o método STAR: situação, tarefa, ação e resultado.`
        : 'Use o método STAR: situação, tarefa, ação e resultado.',
      { company: exp.company, role: exp.role },
    );
  }
  if (exps.length === 0) {
    push(
      'comportamental',
      'Fale sobre você e sua trajetória até aqui.',
      'Em cerca de 1 minuto: onde estudou e trabalhou, o que aprendeu e por que essa vaga agora.',
    );
  }

  // --- Técnica / prática ---------------------------------------------------
  const titleNorm = normalizeText(title);
  if (/estag/.test(titleNorm)) {
    push(
      'tecnica',
      'O que você está aprendendo na faculdade que você usaria nessa vaga?',
      resume.education[0]
        ? `Você cursa ${resume.education[0].degree} — ligue uma matéria ou projeto do curso à rotina da vaga.`
        : 'Ligue algo que você está estudando à rotina da vaga.',
    );
  } else if (/administrativ/.test(titleNorm)) {
    push(
      'tecnica',
      'Como você organiza suas tarefas quando tem várias demandas ao mesmo tempo?',
      'Cite um exemplo real: planilha, lista, prioridade por prazo — o que você de fato já usou.',
    );
  } else {
    const skill = resume.skills[0];
    push(
      'tecnica',
      skill
        ? `Quais ferramentas ou sistemas você já usou que ajudariam nessa vaga? Fale de ${skill} e de outras que você domina.`
        : 'Quais ferramentas ou sistemas você já usou que ajudariam nessa vaga?',
      'Cite ferramentas reais que você usou no trabalho ou na faculdade, com um exemplo de uso.',
    );
  }

  const tips: string[] = [
    'Responda com o método STAR: situação, tarefa, ação e resultado — sempre com um exemplo real.',
    'Respostas de 1 a 2 minutos são o ideal: direto ao ponto, sem enrolar.',
  ];
  for (const exp of resume.experiences.slice(0, 3)) {
    const bullet = firstBulletText(exp);
    if (bullet) {
      tips.push(
        `Na ${exp.company} (${exp.role}): destaque "${cleanSentence(bullet)}".`,
      );
    }
  }
  tips.push('Leve o currículo em PDF no celular — se pedirem, você envia na hora.');
  tips.push('Chegue 10 minutos antes; se for online, teste câmera e microfone antes.');

  const candidateQuestions = [
    'Como é o dia a dia dessa vaga?',
    'O que a empresa espera de quem entrar nos primeiros 90 dias?',
    'Quais são os próximos passos do processo seletivo?',
  ];

  return {
    jobTitle: title,
    company,
    questions: questions.slice(0, 8),
    tips,
    candidateQuestions,
    engine: 'local',
  };
}

/**
 * Prompt para o Gemini (quando há chave) gerar o treino. As mesmas regras
 * do gerador local: só fatos da vaga e do currículo, sem inventar nada
 * sobre a empresa ou o candidato.
 */
export function buildInterviewGeminiPrompt(
  job: InterviewJobInput,
  resume: ResumeContent,
): string {
  const experiences = resume.experiences.slice(0, 4).map((e) => ({
    empresa: e.company,
    cargo: e.role,
    periodo: `${e.startDate} – ${e.current ? 'Atual' : e.endDate}`,
    tarefas: e.bullets.slice(0, 4),
  }));
  return [
    `Cargo: ${job.title}`,
    `Empresa: ${job.company}`,
    `Local: ${job.location ?? ''} ${job.workMode ? `(${job.workMode})` : ''}`,
    `Descrição da vaga:\n${job.description.slice(0, 4000)}`,
    '',
    `Currículo do candidato (só use o que está aqui, nunca invente experiências, empresas ou habilidades):`,
    `Resumo: ${resume.summary.slice(0, 800)}`,
    `Experiências: ${JSON.stringify(experiences)}`,
    `Habilidades: ${resume.skills.slice(0, 15).join(', ')}`,
    `Formação: ${resume.education.map((e) => `${e.degree} — ${e.institution}`).join('; ')}`,
    '',
    'Gere um treino de entrevista em português: 5 a 8 perguntas, misturando as categorias "empresa", "vaga", "comportamental" e "tecnica".',
    'Regras: perguntas sobre a empresa só podem usar o que está na descrição da vaga ou pedir que o candidato pesquise — nunca afirme fatos sobre a empresa que não estão na descrição. Perguntas comportamentais devem citar empresas e cargos reais do currículo. Cada pergunta precisa de uma dica curta de como responder. Inclua 3 a 5 dicas gerais e 3 perguntas que o candidato pode fazer ao entrevistador.',
  ].join('\n');
}

/**
 * Valida a resposta do Gemini: tira duplicadas, limita a 8 perguntas,
 * garante ao menos 1 pergunta sobre a empresa. Se vier inválida, usa o
 * gerador local — nunca entrega um treino vazio ou inventado.
 */
export function sanitizeInterviewPrep(
  raw: unknown,
  job: InterviewJobInput,
  resume: ResumeContent,
): InterviewPrep {
  const fallback = generateInterviewPrepLocal(job, resume);
  if (!raw || typeof raw !== 'object') return fallback;
  const data = raw as {
    questions?: unknown;
    tips?: unknown;
    candidateQuestions?: unknown;
  };
  if (!Array.isArray(data.questions)) return fallback;
  const validCategories = new Set<string>([
    'empresa',
    'vaga',
    'comportamental',
    'tecnica',
  ]);
  // Guarda de coerência: pergunta ou dica que cita empresa que não
  // está no currículo nem na vaga (fato inventado sobre o candidato
  // ou sobre a empresa) é descartada.
  const allowedText = [
    ...resume.experiences.map((e) => `${e.company} ${e.role}`),
    job.company,
    job.title,
  ].join(' ');
  const seen = new Set<string>();
  const questions: InterviewQuestion[] = [];
  for (const item of data.questions) {
    if (!item || typeof item !== 'object') continue;
    const q = item as {
      category?: unknown;
      question?: unknown;
      hint?: unknown;
    };
    const question = String(q.question ?? '').trim();
    const category = String(q.category ?? '').trim();
    if (!question || question.length < 8) continue;
    if (!validCategories.has(category)) continue;
    if (mentionsUnknownCompany(question, allowedText)) continue;
    const key = normalizeText(question);
    if (seen.has(key)) continue;
    seen.add(key);
    questions.push({
      id: `q-${questions.length + 1}`,
      category: category as InterviewQuestionCategory,
      question,
      hint: String(q.hint ?? '').trim() || 'Responda com um exemplo real, usando o método STAR.',
    });
    if (questions.length >= 8) break;
  }
  if (questions.length < 3 || !questions.some((q) => q.category === 'empresa')) {
    return fallback;
  }
  const strList = (value: unknown, max: number): string[] => {
    if (!Array.isArray(value)) return [];
    return value
      .map((v) => String(v ?? '').trim())
      .filter((v) => v.length > 3)
      .filter((v) => !mentionsUnknownCompany(v, allowedText))
      .slice(0, max);
  };
  const tips = strList(data.tips, 6);
  const candidateQuestions = strList(data.candidateQuestions, 4);
  return {
    jobTitle: job.title.trim() || 'a vaga',
    company: job.company.trim() || 'a empresa',
    questions,
    tips: tips.length > 0 ? tips : fallback.tips,
    candidateQuestions:
      candidateQuestions.length > 0
        ? candidateQuestions
        : fallback.candidateQuestions,
    engine: 'gemini',
  };
}

const STAR_MARKERS = [
  'situacao',
  'tarefa',
  'acao',
  'resultado',
  'desafio',
  'aprendi',
  'resolvi',
  'consegui',
  'fiz',
  'entreguei',
];
const FILLERS = ['sei la', 'tipo', 'acho que', 'nao sei', 'sei la'];

/**
 * Avaliação local da resposta: heurística honesta (tamanho, método STAR,
 * números, menção à vaga/empresa). Não finge ser uma correção humana —
 * a nota vem com o que foi bom e o que melhorar.
 */
export function evaluateAnswerLocally(
  question: InterviewQuestion,
  answer: string,
  job: InterviewJobInput,
): InterviewFeedback {
  const text = (answer || '').trim();
  const norm = normalizeText(text);
  const words = text.split(/\s+/).filter(Boolean).length;
  let score = 40;
  const strengths: string[] = [];
  const improvements: string[] = [];

  if (words >= 20 && words <= 120) {
    score += 25;
    strengths.push('Resposta com bom tamanho: direta, sem enrolar.');
  } else if (words > 120 && words <= 220) {
    score += 20;
    strengths.push('Resposta completa, com contexto.');
  } else if (words < 15) {
    score -= 15;
    improvements.push('Resposta muito curta: conte um exemplo real, com situação, ação e resultado.');
  } else {
    score -= 10;
    improvements.push('Resposta longa demais: tente resumir em 1 a 2 minutos de fala.');
  }

  const starHits = STAR_MARKERS.filter((m) => norm.includes(m));
  if (starHits.length >= 2) {
    score += 15;
    strengths.push('Você usou a estrutura STAR (situação, ação, resultado).');
  } else if (starHits.length === 1) {
    score += 5;
    improvements.push('Tente estruturar com o método STAR: situação, tarefa, ação e resultado.');
  } else {
    improvements.push('Conte um exemplo com começo, meio e fim: o que aconteceu, o que você fez e o que resultou.');
  }

  if (/\d/.test(text)) {
    score += 5;
    strengths.push('Você trouxe números/dados — isso deixa o exemplo concreto.');
  }
  const companyNorm = normalizeText(job.company);
  if (companyNorm && companyNorm.length > 2 && norm.includes(companyNorm.split(' ')[0])) {
    score += 5;
    strengths.push('Você mencionou a empresa — mostra interesse na vaga.');
  }
  const fillerHits = FILLERS.filter((f) => norm.includes(f));
  if (fillerHits.length > 0) {
    score -= Math.min(10, fillerHits.length * 5);
    improvements.push('Evite "sei lá", "tipo" e "acho que" — fale com segurança sobre o que você fez.');
  }
  if (question.experienceRef && !norm.includes(normalizeText(question.experienceRef.company).split(' ')[0])) {
    improvements.push(
      `Cite sua experiência na ${question.experienceRef.company} — ela é o seu melhor exemplo aqui.`,
    );
  }

  score = Math.max(0, Math.min(100, score));
  const outlineParts = [
    '1) Contexto: onde e quando isso aconteceu.',
    '2) Ação: o que VOCÊ fez (não a equipe).',
    '3) Resultado: o que mudou por causa da sua ação — com número, se tiver.',
  ];
  return {
    score,
    strengths: strengths.length > 0 ? strengths : ['Você respondeu — praticar já é o primeiro passo.'],
    improvements:
      improvements.length > 0
        ? improvements
        : ['Boa resposta! Para lapidar, tente incluir um número ou resultado concreto.'],
    modelOutline: outlineParts.join('\n'),
  };
}
