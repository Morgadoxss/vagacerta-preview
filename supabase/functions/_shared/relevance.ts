/**
 * Cópia adaptada de shared/relevance.ts para as Edge Functions (Deno):
 * imports com extensão .ts, sem APIs de Node. Guardas contra invenção: só fato que consta no currículo.
 * Ao mudar uma regra aqui, mudar também no arquivo original (e
 * vice-versa) para as duas versões não divergirem.
 */
/**
 * Sentido e coerência em toda a IA do site (regra do usuário).
 *
 * Vale para melhorar, adaptar, cartas, treino de entrevista, análise e
 * importação: a IA só usa fatos reais do currículo da própria pessoa, só
 * o que fizer sentido e for coerente com o contexto declarado (cargo,
 * área e nível da vaga ou do campo), nada inventado, nada de outra área
 * sem relação e nada que contradiga o que ele declarou. Se não houver
 * fato coerente para acrescentar, deixa como está e avisa honestamente.
 *
 * Tudo aqui é determinístico (sem chamada de IA), para servir de guarda
 * também quando o modelo desobedece o prompt.
 */
import type { ResumeContent } from './types.ts';

/** Normaliza para comparação: minúsculas, sem acento, só letras/números/espaço. */
export function normalizeForMatch(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A frase (normalizada) aparece no texto, respeitando fronteira de palavra? */
export function mentionsPhrase(text: string, phrase: string): boolean {
  const nText = normalizeForMatch(text);
  const nPhrase = normalizeForMatch(phrase);
  if (!nPhrase) return false;
  return new RegExp(`\\b${escapeRegExp(nPhrase)}\\b`).test(nText);
}

/** Divide um texto em frases, mantendo a pontuação final de cada uma. */
export function splitSentences(text: string): string[] {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  return (
    cleaned.match(/[^.!?]+[.!?]+["')\]]*\s*/g) ?? [cleaned]
  ).map((s) => s.trim()).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Áreas (domínios) — para julgar se um fato tem relação com o objetivo.
// ---------------------------------------------------------------------------

/** Palavras/frases que marcam cada área (já normalizadas, sem acento). */
const DOMAIN_KEYWORDS: Record<string, string[]> = {
  ti: [
    'ti', 'tecnologia da informacao', 'tecnologia', 'informatica',
    'suporte tecnico', 'assistente tecnico', 'tecnico em informatica',
    'tecnico em redes', 'tecnico de suporte', 'sistema', 'sistemas',
    'software', 'hardware', 'rede', 'redes', 'dados', 'programacao',
    'desenvolvimento', 'computador', 'computadores', 'help desk',
    'infraestrutura', 'banco de dados', 'power bi', 'erp',
    'analise e desenvolvimento de sistemas', 'ads',
  ],
  administrativo: [
    'administrativo', 'administracao', 'escritorio',
    'rotina administrativa', 'rotinas administrativas', 'planilha',
    'planilhas', 'documento', 'documentos', 'arquivo', 'faturamento',
    'rh', 'recursos humanos', 'departamento pessoal', 'recepcao',
    'recepcionista', 'secretaria', 'backoffice', 'apoio administrativo',
  ],
  vendas: [
    'venda', 'vendas', 'vendedor', 'vendedora', 'comercial',
    'consultor de vendas', 'loja', 'balcao', 'caixa',
    'atendimento ao cliente', 'atendente', 'cliente', 'clientes',
    'pedidos', 'telemarketing',
  ],
  cozinha: [
    'cozinha', 'culinaria', 'restaurante', 'lanchonete', 'lanche',
    'lanches', 'preparo de lanches', 'chef', 'cozinheiro',
    'ajudante de cozinha', 'fast food', 'salao',
  ],
  logistica: [
    'logistica', 'almoxarifado', 'estoque', 'expedicao', 'conferente',
    'empilhadeira', 'separador', 'entregador', 'delivery', 'motorista',
    'entregas',
  ],
  saude: [
    'saude', 'enfermagem', 'enfermeiro', 'farmacia', 'clinica',
    'hospital', 'medicina', 'cuidador', 'fisioterapia',
  ],
  financeiro: [
    'financeiro', 'contabil', 'contabilidade', 'fiscal', 'banco',
    'tesouraria', 'cobranca', 'contas a pagar',
  ],
  producao: [
    'producao', 'industrial', 'industria', 'operador', 'fabrica',
    'montagem', 'linha de producao', 'chao de fabrica', 'operacao',
    'operacional',
  ],
  educacao: [
    'educacao', 'professor', 'escola', 'ensino', 'pedagogia',
    'instrutor', 'treinamento', 'aulas',
  ],
};

/** Áreas presentes no texto (pelas palavras/frases que ele usa). */
export function domainsOfText(text: string): Set<string> {
  const found = new Set<string>();
  const norm = normalizeForMatch(text);
  if (!norm) return found;
  for (const [domain, keywords] of Object.entries(DOMAIN_KEYWORDS)) {
    for (const keyword of keywords) {
      if (new RegExp(`\\b${escapeRegExp(keyword)}\\b`).test(norm)) {
        found.add(domain);
        break;
      }
    }
  }
  return found;
}

// ---------------------------------------------------------------------------
// Nível declarado (para não afirmar cargo sênior para quem quer começar).
// ---------------------------------------------------------------------------

const ENTRY_LEVEL_MARKERS = [
  'jovem aprendiz', 'estagio', 'estagiario', 'trainee',
  'primeiro emprego', 'junior',
];

/** O texto declara um nível de entrada (aprendiz/estágio/trainee/júnior)? */
export function isEntryLevelGoal(text: string): boolean {
  const norm = normalizeForMatch(text);
  return ENTRY_LEVEL_MARKERS.some((m) => norm.includes(m));
}

const SENIOR_SIGNALS = [
  'senior', 'lider', 'lideranca', 'liderar', 'liderando', 'gerente',
  'coordenador', 'supervisor', 'especialista', 'gestao de equipe',
  'chefe', 'diretor', 'gerencia',
];

/** O texto afirma senioridade/liderança (cargo sênior, gestão de equipe)? */
export function hasSeniorSignal(text: string): boolean {
  const norm = normalizeForMatch(text);
  return SENIOR_SIGNALS.some((s) =>
    new RegExp(`\\b${escapeRegExp(s)}\\b`).test(norm),
  );
}

// ---------------------------------------------------------------------------
// Habilidades genéricas (valem para objetivos de escritório/tecnologia).
// ---------------------------------------------------------------------------

const SOFT_SKILLS = [
  'trabalho em equipe', 'comunicacao', 'organizacao', 'proatividade',
  'pontualidade', 'responsabilidade', 'comprometimento', 'disciplina',
  'atencao aos detalhes', 'facilidade de aprendizado',
  'relacionamento interpessoal',
];
const OFFICE_TOOLS = [
  'excel', 'pacote office', 'microsoft office', 'word', 'powerpoint',
  'planilhas', 'informatica',
];
/** Áreas de escritório/tecnologia, onde ferramenta de escritório vale. */
const DESK_DOMAINS = new Set(['ti', 'administrativo', 'financeiro', 'vendas']);

function isGenericSkillForGoal(factText: string, goalDomains: Set<string>): boolean {
  const norm = normalizeForMatch(factText);
  if (SOFT_SKILLS.some((s) => norm.includes(s))) return true;
  if (!OFFICE_TOOLS.some((s) => norm.includes(s))) return false;
  for (const d of goalDomains) if (DESK_DOMAINS.has(d)) return true;
  return false;
}

/**
 * O fato tem relação direta e coerente com o objetivo declarado?
 * - Nunca vale fato com sinal de senioridade para objetivo de entrada.
 * - Objetivo com área: só vale fato da mesma área, ou habilidade
 *   genérica (soft skill, ou ferramenta de escritório para objetivo de
 *   escritório/tecnologia).
 * - Objetivo genérico (sem área, ex.: "Jovem Aprendiz/Estagiário"):
 *   vale qualquer experiência de entrada — o objetivo está aberto.
 * - Sem objetivo declarado: não há com o que conflitar.
 */
export function isFactRelevantToGoal(factText: string, goalText: string): boolean {
  const goal = (goalText || '').trim();
  if (!goal) return true;
  if (hasSeniorSignal(factText) && isEntryLevelGoal(goal)) return false;
  const goalDomains = domainsOfText(goal);
  if (goalDomains.size === 0) return true;
  const factDomains = domainsOfText(factText);
  if (factDomains.size === 0) {
    return isGenericSkillForGoal(factText, goalDomains);
  }
  for (const d of factDomains) if (goalDomains.has(d)) return true;
  return false;
}

/** Norte de relevância do currículo: o objetivo; sem ele, o resumo. */
export function goalTextForContent(content: ResumeContent): string {
  return (content.objective || '').trim() || (content.summary || '').trim();
}

// ---------------------------------------------------------------------------
// Fatos do currículo (para checar o que a IA menciona).
// ---------------------------------------------------------------------------

/** Frases de fatos do currículo: cargos, empresas, habilidades, formação. */
export function extractResumeFacts(content: ResumeContent): string[] {
  const facts: string[] = [];
  for (const e of content.experiences ?? []) {
    if (e.role?.trim()) facts.push(e.role.trim());
    if (e.company?.trim()) facts.push(e.company.trim());
    for (const b of e.bullets ?? []) if (b.trim()) facts.push(b.trim());
  }
  for (const s of content.skills ?? []) if (s.trim()) facts.push(s.trim());
  for (const ed of content.education ?? []) {
    if (ed.degree?.trim()) facts.push(ed.degree.trim());
    if (ed.institution?.trim()) facts.push(ed.institution.trim());
  }
  for (const l of content.languages ?? []) if (l.name?.trim()) facts.push(l.name.trim());
  for (const c of content.certifications ?? []) if (c.title?.trim()) facts.push(c.title.trim());
  return facts.filter((f) => f.length >= 2);
}

/** Texto plano com todo o currículo (para checar números e menções). */
export function flattenResumeForMatch(content: ResumeContent): string {
  const parts: string[] = [content.objective, content.summary];
  for (const e of content.experiences ?? []) {
    parts.push(e.role, e.company, e.location, e.startDate, e.endDate, ...(e.bullets ?? []));
  }
  for (const ed of content.education ?? []) {
    parts.push(ed.degree, ed.institution, ed.period, ed.details ?? '');
  }
  parts.push(...(content.skills ?? []));
  for (const l of content.languages ?? []) parts.push(l.name, l.level);
  for (const c of content.certifications ?? []) parts.push(c.title, c.issuer ?? '', c.year ?? '');
  return parts.filter(Boolean).join(' ');
}

// ---------------------------------------------------------------------------
// Guarda de texto gerado: tira frases sem sentido, inventadas ou repetidas.
// ---------------------------------------------------------------------------

/** Palavras que são lugares ou termos genéricos (não são empresa inventada). */
const PLACE_ALLOWLIST = [
  'sao paulo', 'sao', 'paulo', 'rio de janeiro', 'rio', 'janeiro',
  'belo horizonte', 'suzano', 'mogi das cruzes', 'mogi', 'cruzes',
  'brasil', 'guarulhos', 'itaquaquecetuba', 'santo andre', 'sao bernardo',
];
const GENERIC_CAPITALIZED = [
  'linkedin', 'whatsapp', 'pdf', 'ats', 'star', 'clt', 'pj', 'mei',
  'fgts', 'inss', 'cnpj',
];

/** Números com unidade de resultado (métrica) que a frase afirma. */
const METRIC_PATTERN =
  /(\d+(?:[.,]\d+)?)\s*(%|por cento|clientes?|vendas|reais|r\$|mil|milh(?:ao|oes)|anos? de experi|meses de experi)/i;

/** A frase menciona um nome próprio depois de preposição que não está no currículo nem na vaga? */
export function mentionsUnknownCompany(
  sentence: string,
  allowedText: string,
): boolean {
  return mentionsUnknownProperNoun(sentence, allowedText);
}

/** A frase afirma uma métrica (número) que não existe no currículo? */
export function mentionsUnknownMetric(
  sentence: string,
  resumeText: string,
): boolean {
  return mentionsUnknownMetricInternal(sentence, resumeText);
}

/**
 * Um tópico de experiência é confiável? Tira tópicos que citam empresa
 * que não está no currículo nem na vaga, ou métrica inventada.
 */
export function isBulletGrounded(
  bullet: string,
  content: ResumeContent,
  allowedPhrases: string[] = [],
): boolean {
  const resumeText = flattenResumeForMatch(content);
  const allowedText = [resumeText, ...allowedPhrases].join(' ');
  if (mentionsUnknownProperNoun(bullet, allowedText)) return false;
  if (mentionsUnknownMetricInternal(bullet, resumeText)) return false;
  return true;
}

/** A frase menciona um nome próprio depois de preposição que não está no currículo nem na vaga? */
function mentionsUnknownProperNoun(
  sentence: string,
  allowedText: string,
): boolean {
  const re =
    /(?:\b[Nn]a|\b[Nn]o|\b[Ee]m|\b[Dd]a|\b[Dd]o|\b[Dd]as|\b[Dd]os|\b[Pp]ela|\b[Pp]elo)\s+([A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇ]*(?:\s+(?:e|de|do|da|dos|das|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][\wÁÉÍÓÚÂÊÔÃÕÇ]*))*)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(sentence)) !== null) {
    const phrase = match[1].replace(/\s+(e|de|do|da|dos|das)\s*$/i, '').trim();
    const norm = normalizeForMatch(phrase);
    if (!norm) continue;
    if (PLACE_ALLOWLIST.includes(norm)) continue;
    if (GENERIC_CAPITALIZED.includes(norm)) continue;
    if (mentionsPhrase(allowedText, phrase)) continue;
    const firstWord = norm.split(' ')[0];
    if (PLACE_ALLOWLIST.includes(firstWord)) continue;
    if (GENERIC_CAPITALIZED.includes(firstWord)) continue;
    if (mentionsPhrase(allowedText, firstWord)) continue;
    return true;
  }
  return false;
}

/** A frase afirma uma métrica (número) que não existe no currículo? */
function mentionsUnknownMetricInternal(sentence: string, resumeText: string): boolean {
  const m = METRIC_PATTERN.exec(sentence);
  if (!m) return false;
  const digits = m[1].replace(/[.,]/g, '');
  return !normalizeForMatch(resumeText).includes(digits);
}

const STOPWORDS = new Set([
  'para', 'como', 'mais', 'sobre', 'com', 'sem', 'pela', 'pelo', 'pelos',
  'pelas', 'entre', 'apos', 'desde', 'porque', 'quando', 'onde', 'qual',
  'quais', 'quem', 'esse', 'essa', 'isso', 'este', 'esta', 'isto',
  'aquele', 'aquela', 'aquilo', 'muito', 'muita', 'seu', 'sua', 'seus',
  'suas', 'meu', 'minha', 'meus', 'minhas', 'que', 'e', 'ou', 'de', 'do',
  'da', 'dos', 'das', 'em', 'na', 'no', 'nas', 'nos', 'por', 'ao', 'aos',
]);

/** A frase é basicamente uma reescrita do texto original? */
function isRewriteOfOriginal(sentence: string, original: string): boolean {
  const normSentence = normalizeForMatch(sentence);
  const normOriginal = normalizeForMatch(original);
  if (!normSentence || !normOriginal) return false;
  if (normOriginal.includes(normSentence) || normSentence.includes(normOriginal)) return true;
  const words = normSentence.split(' ').filter((w) => w.length >= 4 && !STOPWORDS.has(w));
  if (words.length === 0) return false;
  const present = words.filter((w) => normOriginal.includes(w)).length;
  return present / words.length >= 0.6;
}

export interface SanitizeGeneratedOptions {
  /** Texto que o usuário escreveu (a reescrita parte dele). */
  original: string;
  /** Texto devolvido pela IA. */
  generated: string;
  /** Objetivo declarado (norte de relevância e de nível). */
  goalText: string;
  /** Currículo da própria conta (fatos permitidos). */
  content?: ResumeContent;
  /** Menções permitidas além do currículo (ex.: cargo/empresa da vaga). */
  allowedPhrases?: string[];
}

/**
 * Limpa um texto gerado pela IA, frase por frase: mantém reescritas do
 * original e frases com fatos coerentes com o objetivo; tira frases que
 * afirmam senioridade para objetivo de entrada, fatos de outra área sem
 * relação, nomes próprios inventados (empresa que não está no currículo
 * nem na vaga), métricas inventadas e frases repetidas.
 */
export function sanitizeGeneratedText(opts: {
  original: string;
  generated: string;
  goalText: string;
  content?: ResumeContent;
  allowedPhrases?: string[];
}): { text: string; removed: number } {
  const goalDomains = domainsOfText(opts.goalText);
  const entryLevel = isEntryLevelGoal(opts.goalText);
  const resumeText = opts.content ? flattenResumeForMatch(opts.content) : '';
  const allowedText = [resumeText, ...(opts.allowedPhrases ?? [])].join(' ');
  const sentences = splitSentences(opts.generated);
  const kept: string[] = [];
  const seen = new Set<string>();
  let removed = 0;
  for (const sentence of sentences) {
    const norm = normalizeForMatch(sentence);
    if (!norm) continue;
    if (seen.has(norm)) {
      removed++;
      continue;
    }
    seen.add(norm);
    // Reescrita do que o usuário já tinha escrito: sempre vale.
    if (isRewriteOfOriginal(sentence, opts.original)) {
      kept.push(sentence);
      continue;
    }
    // Senioridade afirmada para quem declarou nível de entrada: fora.
    if (entryLevel && hasSeniorSignal(sentence)) {
      removed++;
      continue;
    }
    // Fato de outra área, sem relação com o objetivo declarado: fora.
    if (goalDomains.size > 0) {
      const sentenceDomains = domainsOfText(sentence);
      if (sentenceDomains.size > 0) {
        let overlaps = false;
        for (const d of sentenceDomains) if (goalDomains.has(d)) overlaps = true;
        if (!overlaps) {
          removed++;
          continue;
        }
      } else if (
        opts.content &&
        extractResumeFacts(opts.content).some((f) => mentionsPhrase(sentence, f)) &&
        !isGenericSkillForGoal(sentence, goalDomains)
      ) {
        removed++;
        continue;
      }
    }
    // Empresa (nome próprio) que não está no currículo nem na vaga: fora.
    if (mentionsUnknownProperNoun(sentence, allowedText)) {
      removed++;
      continue;
    }
    // Métrica inventada (número que não existe no currículo): fora.
    if (opts.content && mentionsUnknownMetricInternal(sentence, resumeText)) {
      removed++;
      continue;
    }
    kept.push(sentence);
  }
  return { text: kept.join(' '), removed };
}

// ---------------------------------------------------------------------------
// Guarda da importação: o que o parse devolve precisa constar no texto-fonte.
// ---------------------------------------------------------------------------

/** O item aparece no texto-fonte (verbatim ou com 80% das palavras)? */
export function sourceSupportsItem(
  itemText: string,
  sourceText: string,
  minOverlap = 0.8,
): boolean {
  const normItem = normalizeForMatch(itemText);
  const normSource = normalizeForMatch(sourceText);
  if (!normItem) return false;
  if (normSource.includes(normItem)) return true;
  const words = normItem
    .split(' ')
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  if (words.length === 0) return false;
  const present = words.filter((w) => normSource.includes(w)).length;
  return present / words.length >= minOverlap;
}

export interface ParsedResumeLike {
  contact: { fullName?: string; email?: string; phone?: string; [key: string]: unknown };
  content: {
    objective?: string;
    summary?: string;
    experiences?: Array<{
      id?: string;
      role?: string;
      company?: string;
      location?: string;
      startDate?: string;
      endDate?: string;
      current?: boolean;
      bullets?: string[];
    }>;
    education?: Array<{
      id?: string;
      degree?: string;
      institution?: string;
      period?: string;
      details?: string;
    }>;
    skills?: string[];
    languages?: Array<{ id?: string; name?: string; level?: string }>;
    certifications?: Array<{ id?: string; title?: string; issuer?: string; year?: string; description?: string }>;
    [key: string]: unknown;
  };
}

/**
 * Limpa um currículo parseado pela IA contra o texto-fonte: tira
 * habilidades, tópicos, empresas, formações e nomes que não constam no
 * texto que o usuário enviou. O objetivo é conferido com tolerância
 * menor (pode ter sido levemente normalizado); o resumo não é conferido
 * (o parse pode condensá-lo).
 */
export function sanitizeParsedAgainstSource<T extends ParsedResumeLike>(
  parsed: T,
  rawText: string,
): T {
  const name = (parsed.contact.fullName ?? '').trim();
  const contact = {
    ...parsed.contact,
    fullName:
      !name || sourceSupportsItem(name, rawText, 0.8) ? name : '',
  };
  const objective = (parsed.content.objective ?? '').trim();
  const experiences = (parsed.content.experiences ?? []).filter((e) => {
    const company = (e.company ?? '').trim();
    if (!company && !(e.role ?? '').trim()) return false;
    // Empresa inventada: fora a experiência inteira.
    if (company && !sourceSupportsItem(company, rawText)) return false;
    return true;
  }).map((e) => ({
    ...e,
    role:
      (e.role ?? '').trim() && sourceSupportsItem(e.role ?? '', rawText)
        ? e.role
        : '',
    bullets: (e.bullets ?? []).filter((b) => sourceSupportsItem(b, rawText)),
  }));
  const education = (parsed.content.education ?? []).filter((ed) =>
    sourceSupportsItem(ed.degree ?? '', rawText),
  );
  const skills = (parsed.content.skills ?? []).filter((s) =>
    sourceSupportsItem(s, rawText),
  );
  const languages = (parsed.content.languages ?? []).filter((l) =>
    sourceSupportsItem(l.name ?? '', rawText),
  );
  const certifications = (parsed.content.certifications ?? []).filter((c) =>
    sourceSupportsItem(c.title ?? '', rawText),
  );
  return {
    ...parsed,
    contact,
    content: {
      ...parsed.content,
      objective:
        !objective || sourceSupportsItem(objective, rawText, 0.7)
          ? objective
          : '',
      experiences,
      education,
      skills,
      languages,
      certifications,
    },
  };
}

// ---------------------------------------------------------------------------
// Guarda da análise ATS (Gemini): pontos fortes e sugestões.
// ---------------------------------------------------------------------------

/**
 * Filtra pontos fortes da análise: tira os que afirmam métrica ou empresa
 * que não existem no currículo. Sugestões que contradizem o currículo
 * (dizem que falta algo que já está lá) também saem.
 */
export function sanitizeAnalysisFeedback<
  S extends { title: string; reason: string; actionText: string },
>(
  strengths: string[],
  suggestions: S[],
  content: ResumeContent,
): { strengths: string[]; suggestions: S[] } {
  const resumeText = flattenResumeForMatch(content);
  const facts = extractResumeFacts(content);
  const keptStrengths = strengths.filter((s) => {
    if (!s.trim()) return false;
    if (mentionsUnknownMetricInternal(s, resumeText)) return false;
    if (mentionsUnknownProperNoun(s, resumeText)) return false;
    return true;
  });
  const lackPattern =
    /\b(falta|faltam|nao tem|não tem|sem|adicione|inclua|acrescente|falta de|ausencia|ausência)\b/i;
  const keptSuggestions = suggestions.filter((s) => {
    const text = `${s.title} ${s.reason} ${s.actionText}`;
    if (!lackPattern.test(text)) return true;
    // Diz que falta algo que já está no currículo? Contradição — fora.
    return !facts.some(
      (f) => f.length >= 4 && mentionsPhrase(text, f),
    );
  });
  return { strengths: keptStrengths, suggestions: keptSuggestions };
}

// ---------------------------------------------------------------------------
// Qualidade do texto (padrão alto: português correto e natural, sem
// repetição e sem frase genérica vazia).
// ---------------------------------------------------------------------------

/** Frases genéricas vazias: falam muito e não dizem nada sobre a pessoa. */
export const GENERIC_FILLERS = [
  'forte foco em entregas mensuráveis',
  'colaboração entre áreas e qualidade técnica',
  'profissional dedicado e comprometido',
  'profissional proativo e dinâmico',
  'altamente motivado',
  'apaixonado por desafios',
  'facilidade em trabalhar em equipe, aprender rápido',
  'transformar demandas complexas em entregas claras',
  'sou uma pessoa dedicada',
];

/** Frases genéricas vazias presentes no texto (normalizado). */
export function findGenericFillers(text: string): string[] {
  const norm = normalizeForMatch(text);
  return GENERIC_FILLERS.filter((f) => norm.includes(normalizeForMatch(f)));
}

/**
 * Problemas de qualidade de um texto de currículo: frases repetidas,
 * frases genéricas vazias, falta de ponto final, espaços duplos e frases
 * soltas sem ligação (2 palavras ou menos). Não verifica concordância
 * (isso é conferido lendo os exemplos); verifica estrutura.
 */
export function qualityIssues(text: string): string[] {
  const issues: string[] = [];
  const sentences = splitSentences(text);
  const seen = new Set<string>();
  for (const s of sentences) {
    const n = normalizeForMatch(s);
    if (seen.has(n)) issues.push(`frase repetida: "${s}"`);
    seen.add(n);
    if (n.split(' ').length <= 2) issues.push(`frase solta sem ligação: "${s}"`);
  }
  for (const f of findGenericFillers(text)) {
    issues.push(`frase genérica vazia: "${f}"`);
  }
  const trimmed = (text || '').trim();
  if (trimmed && !/[.!?…]$/.test(trimmed)) {
    issues.push('texto não termina com ponto final');
  }
  // Espaços duplos na mesma linha — quebra de parágrafo (\n\n) não é
  // defeito: cartas e resumos multi-parágrafo usam-na normalmente.
  if (/[ \t]{2,}/.test(text)) issues.push('espaços duplos');
  return issues;
}
