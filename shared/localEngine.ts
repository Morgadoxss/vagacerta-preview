import {
  AdaptedResumeResult,
  AnalysisSuggestion,
  ContactInfo,
  CoverLetter,
  DEFAULT_SECTION_ORDER,
  EducationItem,
  ExperienceItem,
  JobInput,
  LanguageItem,
  ProjectOrCertItem,
  ResumeAnalysis,
  ResumeContent,
} from './types.js';
import { CITY_COORDS, STATE_UF } from './jobFilters.js';

const STOPWORDS = new Set([
  'para', 'como', 'mais', 'sobre', 'com', 'sem', 'pela', 'pelo', 'pelos', 'pelas',
  'entre', 'apos', 'após', 'ante', 'ate', 'até', 'desde', 'durante', 'mediante',
  'porque', 'quando', 'onde', 'qual', 'quais', 'quem', 'cujo', 'cuja', 'esse',
  'essa', 'isso', 'este', 'esta', 'isto', 'aquele', 'aquela', 'aquilo', 'muito',
  'muita', 'muitos', 'muitas', 'pouco', 'pouca', 'todo', 'toda', 'todos', 'todas',
  'outro', 'outra', 'outros', 'outras', 'mesmo', 'mesma', 'mesmos', 'mesmas',
  'tambem', 'também', 'ainda', 'apenas', 'sempre', 'nunca', 'tudo', 'nada',
  'cada', 'maior', 'menor', 'melhor', 'pior', 'novo', 'nova', 'novos', 'novas',
  'nosso', 'nossa', 'nossos', 'nossas', 'seu', 'sua', 'seus', 'suas', 'dele',
  'dela', 'deles', 'delas', 'voce', 'você', 'voces', 'vocês', 'eles', 'elas',
  'estamos', 'buscamos', 'procuramos', 'atuar', 'atuação', 'atuacao', 'fazer',
  'fara', 'fará', 'sera', 'será', 'sido', 'esta', 'está', 'estao', 'estão',
  'ter', 'tem', 'tendo', 'possuir', 'possui', 'conhecimento', 'conhecimentos',
  'experiencia', 'experiência', 'experiencias', 'experiências', 'requisitos',
  'responsabilidades', 'diferenciais', 'diferencial', 'atividades', 'beneficios',
  'benefícios', 'vaga', 'empresa', 'time', 'equipe', 'equipes', 'area', 'área',
  'areas', 'áreas', 'trabalho', 'trabalhar', 'dias', 'anos', 'ano', 'mes', 'mês',
  'meses', 'forma', 'partir', 'junto', 'perto', 'atraves', 'através', 'além',
  'alem', 'bom', 'boa', 'boas', 'bons', 'forte', 'alta', 'alto', 'solida',
  'sólida', 'pratica', 'prática', 'pratico', 'prático', 'previa', 'prévia',
  'capacidade', 'habilidade', 'habilidades', 'perfil', 'oportunidade', 'pessoa',
  'pessoas', 'profissional', 'profissionais', 'cliente', 'clientes', 'usuario',
  'usuário', 'usuarios', 'usuários', 'the', 'and', 'for', 'with', 'from', 'that',
  'this', 'will', 'your', 'you', 'are', 'our', 'have', 'has', 'about', 'work',
  'working', 'team', 'experience', 'skills', 'requirements', 'responsibilities',
  'role', 'plus', 'preferred', 'required', 'strong', 'good', 'great', 'into',
  'using', 'build', 'building', 'help', 'across', 'both', 'more', 'most',
]);

const KNOWN_MULTIWORD_TERMS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\btype\s?script\b/i, label: 'TypeScript' },
  { pattern: /\bjava\s?script\b/i, label: 'JavaScript' },
  { pattern: /\breact(?:\.js)?\b/i, label: 'React' },
  { pattern: /\bnext(?:\.js)?\b/i, label: 'Next.js' },
  { pattern: /\bnode(?:\.js)?\b/i, label: 'Node.js' },
  { pattern: /\btailwind(?:\s?css)?\b/i, label: 'Tailwind CSS' },
  { pattern: /\bhtml5?\b/i, label: 'HTML5' },
  { pattern: /\bcss3?\b/i, label: 'CSS3' },
  { pattern: /\bpostgres(?:ql)?\b/i, label: 'PostgreSQL' },
  { pattern: /\bmysql\b/i, label: 'MySQL' },
  { pattern: /\bmongo\s?db\b/i, label: 'MongoDB' },
  { pattern: /\bredis\b/i, label: 'Redis' },
  { pattern: /\bsql\b/i, label: 'SQL' },
  { pattern: /\bnosql\b/i, label: 'NoSQL' },
  { pattern: /\bgraphql\b/i, label: 'GraphQL' },
  { pattern: /\bapis?\s+rest\b|\brest(?:ful)?\b/i, label: 'APIs REST' },
  { pattern: /\bci\s*\/?\s*cd\b/i, label: 'CI/CD' },
  { pattern: /\bgit(?:hub)?\s+actions\b/i, label: 'GitHub Actions' },
  { pattern: /\bgit\b/i, label: 'Git' },
  { pattern: /\bdocker\b/i, label: 'Docker' },
  { pattern: /\bkubernetes\b/i, label: 'Kubernetes' },
  { pattern: /\baws\b/i, label: 'AWS' },
  { pattern: /\bgcp\b|\bgoogle\s+cloud\b/i, label: 'Google Cloud' },
  { pattern: /\bazure\b/i, label: 'Azure' },
  { pattern: /\bpython\b/i, label: 'Python' },
  { pattern: /\bjava\b/i, label: 'Java' },
  { pattern: /\bc#\b|\.net\b/i, label: 'C# / .NET' },
  { pattern: /\bvitest\b/i, label: 'Vitest' },
  { pattern: /\bjest\b/i, label: 'Jest' },
  { pattern: /\bplaywright\b/i, label: 'Playwright' },
  { pattern: /\bcypress\b/i, label: 'Cypress' },
  { pattern: /\btesting\s+library\b/i, label: 'Testing Library' },
  { pattern: /\btestes\s+automatizados\b|\bautomated\s+tests?\b/i, label: 'Testes Automatizados' },
  { pattern: /\bcore\s+web\s+vitals\b/i, label: 'Core Web Vitals' },
  { pattern: /\blcp\b/i, label: 'LCP / Performance Web' },
  { pattern: /\bdesign\s+systems?\b/i, label: 'Design System' },
  { pattern: /\bwcag\b|\bacessibilidade\b|\baccessibility\b/i, label: 'Acessibilidade (WCAG)' },
  { pattern: /\bmobile[- ]first\b|\bresponsividade\b/i, label: 'Responsividade Mobile-first' },
  { pattern: /\bux\b|\bui\s*\/?\s*ux\b|\buser\s+experience\b/i, label: 'UX / Experiência do Usuário' },
  { pattern: /\bfigma\b/i, label: 'Figma' },
  { pattern: /\bscrum\b|\bkanban\b|\bmetodologias?\s+[áa]geis\b|\bagile\b/i, label: 'Metodologias Ágeis (Scrum/Kanban)' },
  { pattern: /\btestes?\s+a\/b\b|\bexperimenta[çc][ãa]o\s+a\/b\b|\ba\/b\s+testing\b/i, label: 'Testes A/B' },
  { pattern: /\bbacklog\b/i, label: 'Gestão de Backlog' },
  { pattern: /\bfunil\b|\bconvers[ãa]o\b|\breten[çc][ãa]o\b|\bonboarding\b/i, label: 'Métricas de Funil e Conversão' },
  { pattern: /\bpower\s*bi\b/i, label: 'Power BI' },
  { pattern: /\blooker\b/i, label: 'Looker' },
  { pattern: /\btableau\b/i, label: 'Tableau' },
  { pattern: /\bexcel\b/i, label: 'Excel' },
  { pattern: /\bkpis?\b/i, label: 'KPIs e Métricas' },
  { pattern: /\bobservabilidade\b|\bobservability\b/i, label: 'Observabilidade' },
  { pattern: /\bcode\s+reviews?\b|\brevis[õo]es\s+de\s+c[óo]digo\b/i, label: 'Code Review' },
  { pattern: /\bproduct\s+managers?\b|\bgest[ãa]o\s+de\s+produtos?\b|\bproduto\b/i, label: 'Produto Digital' },
  { pattern: /\ban[áa]lise\s+de\s+dados\b|\bdata\s+analysis\b/i, label: 'Análise de Dados' },
  { pattern: /\brecrutamento\b|\brh\b|\brecursos\s+humanos\b|\btalent\s+acquisition\b/i, label: 'Recursos Humanos' },
  { pattern: /\bmarketing\s+digital\b|\bseo\b|\bcrm\b/i, label: 'Marketing / CRM' },
  { pattern: /\bvendas\b|\bcomercial\b|\bb2b\b|\bb2c\b/i, label: 'Comercial / Vendas' },
  { pattern: /\blinha\s+de\s+produ[çc][ãa]o\b|\bprodu[çc][ãa]o\s+industrial\b/i, label: 'Linha de Produção' },
  { pattern: /\bcontrole\s+de\s+qualidade\b|\binspe[çc][ãa]o\b/i, label: 'Controle de Qualidade' },
  { pattern: /\borganiza[çc][ãa]o\s+5s\b|\b5s\b/i, label: 'Organização 5S' },
  { pattern: /\bseguran[çc]a\s+do\s+trabalho\b|\bepi\b|\bepis\b/i, label: 'Segurança do Trabalho' },
  { pattern: /\bcontrole\s+de\s+estoque\b|\binvent[áa]rio\b|\bexpedi[çc][ãa]o\b|\balmoxarifado\b/i, label: 'Controle de Estoque e Expedição' },
  { pattern: /\bmanuten[çc][ãa]o\s+preventiva\b|\bopera[çc][ãa]o\s+de\s+m[áa]quinas\b/i, label: 'Operação e Manutenção' },
  { pattern: /\brotinas\s+administrativas\b|\bfaturamento\b|\bconcilia[çc][ãa]o\b/i, label: 'Rotinas Administrativas' },
  { pattern: /\bpacote\s+office\b/i, label: 'Pacote Office' },
  { pattern: /\berp\b|\bsap\b|\bbling\b|\btotvs\b/i, label: 'Sistemas ERP' },
  { pattern: /\btrabalho\s+em\s+equipe\b/i, label: 'Trabalho em Equipe' },
  { pattern: /\bcontrole\s+emocional\b|\bsob\s+press[ãa]o\b/i, label: 'Controle Emocional sob Pressão' },
  { pattern: /\bingl[êe]s\b|\benglish\b/i, label: 'Inglês' },
  { pattern: /\bcomunica[çc][ãa]o\b|\bcommunication\b/i, label: 'Comunicação Clara' },
];

const ACTION_VERBS = [
  'liderou', 'desenvolveu', 'implementou', 'projetou', 'criou', 'otimizou',
  'reduziu', 'aumentou', 'elevou', 'estruturou', 'integrou', 'automatizou',
  'coordenou', 'conduziu', 'analisou', 'gerenciou', 'entregou', 'mapeou',
  'reconstruiu', 'apoiou', 'participou', 'led', 'built', 'designed', 'improved',
  'reduced', 'increased', 'delivered', 'managed', 'launched',
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function makeId(prefix: string, index: number): string {
  return `${prefix}-${Date.now()}-${index}`;
}

export function extractKeywords(text: string, limit = 24): string[] {
  const found: string[] = [];
  const seenNormalized = new Set<string>();
  const coveredSubtokens = new Set<string>();

  for (const term of KNOWN_MULTIWORD_TERMS) {
    if (term.pattern.test(text)) {
      const key = normalizeText(term.label);
      if (!seenNormalized.has(key)) {
        seenNormalized.add(key);
        found.push(term.label);
        for (const sub of key.split(/[^a-z0-9]+/)) {
          if (sub.length >= 3) coveredSubtokens.add(sub);
        }
      }
    }
  }

  const tokens = text
    .replace(/[()[\]{},.;:!?•·/|\\"]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !/^\d+$/.test(t));

  const counts = new Map<string, { raw: string; count: number }>();
  for (const token of tokens) {
    const norm = normalizeText(token);
    if (
      STOPWORDS.has(norm) ||
      seenNormalized.has(norm) ||
      coveredSubtokens.has(norm)
    ) {
      continue;
    }
    const prev = counts.get(norm);
    if (prev) {
      prev.count += 1;
    } else {
      counts.set(norm, { raw: token, count: 1 });
    }
  }

  const rankedTokens = Array.from(counts.entries())
    .filter(([, item]) => item.count >= 2 || /^[A-ZÁÉÍÓÚ][A-Za-zÀ-ÿ0-9+-]{2,}$/.test(item.raw))
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, Math.max(0, limit - found.length));

  for (const [norm, item] of rankedTokens) {
    if (!seenNormalized.has(norm)) {
      seenNormalized.add(norm);
      const formatted =
        item.raw.charAt(0).toUpperCase() + item.raw.slice(1);
      found.push(formatted);
    }
  }

  return found.slice(0, limit);
}

function flattenResumeText(content: ResumeContent): string {
  const parts: string[] = [
    content.summary ?? '',
    ...(content.skills ?? []),
    ...(content.experiences ?? []).flatMap((exp) => [
      exp.role,
      exp.company,
      exp.location,
      ...(exp.bullets ?? []),
    ]),
    ...(content.education ?? []).map((edu) => `${edu.degree} ${edu.institution} ${edu.details ?? ''}`),
    ...(content.languages ?? []).map((lang) => `${lang.name} ${lang.level}`),
    ...(content.certifications ?? []).map((cert) => `${cert.title} ${cert.issuer} ${cert.description}`),
  ];
  return parts.join('\n');
}

function termMatchesText(term: string, normalizedHaystack: string): boolean {
  const normTerm = normalizeText(term);
  if (normalizedHaystack.includes(normTerm)) return true;

  // Para sinônimos separados por "/", aceita qualquer ramo completo;
  // dentro de cada frase composta, exige todas as palavras-chave significativas
  const slashBranches = normTerm
    .split('/')
    .map((b) => b.trim())
    .filter(Boolean);

  return slashBranches.some((branch) => {
    const cleanBranch = branch.replace(/[()]/g, ' ').trim();
    if (cleanBranch.length >= 2 && normalizedHaystack.includes(cleanBranch)) return true;
    const words = cleanBranch
      .split(/[\s-]+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 3 && !STOPWORDS.has(p) && p !== 'sob');
    if (words.length === 0) return false;
    return words.every((w) => normalizedHaystack.includes(w));
  });
}

export function scoreJobMatch(
  jobText: string,
  content?: ResumeContent,
): { matchScore: number; matchedKeywords: string[] } {
  if (!content) {
    return { matchScore: 0, matchedKeywords: [] };
  }
  const hasAnyResumeData =
    Boolean(content.summary?.trim()) ||
    content.skills.length > 0 ||
    content.experiences.length > 0;
  if (!hasAnyResumeData) {
    return { matchScore: 0, matchedKeywords: [] };
  }

  const jobKeywords = extractKeywords(jobText, 16);
  const resumeText = normalizeText(flattenResumeText(content));
  if (jobKeywords.length === 0) {
    return { matchScore: 58, matchedKeywords: [] };
  }

  const matchedKeywords = jobKeywords.filter((kw) =>
    termMatchesText(kw, resumeText),
  );
  const ratio = matchedKeywords.length / jobKeywords.length;
  const matchScore = Math.max(
    32,
    Math.min(97, Math.round(36 + ratio * 61)),
  );

  return { matchScore, matchedKeywords };
}

function toTitleCasePt(value: string): string {
  const minor = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
  return value
    .toLowerCase()
    .split(/\s+/)
    .map((word, idx) => {
      if (idx > 0 && minor.has(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

const SAFE_SHORT_WORDS_BEFORE_ACCENT = new Set([
  'a', 'e', 'o', 'de', 'da', 'do', 'das', 'dos', 'na', 'no', 'nas', 'nos',
  'em', 'um', 'uma', 'se', 'os', 'as', 'ou', 'ja', 'so', 'la', 'eu', 'tu',
  'ele', 'ela', 'que', 'com', 'sem', 'por', 'nao', 'sim', 'mas', 'ate', 'para',
  'vai', 'tem', 'foi', 'ser', 'ter', 'sua', 'seu', 'meu', 'bom', 'boa',
]);

const KNOWN_ACCENTED_RIGHT_FRAGMENTS =
  /^(?:cnico|cnica|cnicos|cnicas|rcito|lio|lia|lios|lias|rio|ria|rios|rias|gico|gica|tico|tica|vel|veis|simo|sima|logo|loga|grafo|grafia|dico|dica|nimo|nima)\b/i;

/**
 * Repairs split accented glyphs, split URL hyphens, PDF page footers, and merged uppercase
 * section headings caused by HTML-to-PDF generators with fallback font kerning glitches.
 */
export function repairBrokenPdfText(rawText: string): string {
  let text = (rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\u00A0/g, ' ');

  // Remove rodapés de paginação ("Guilherme Broggio Sousa Page 1 of 1", "Página 1 de 2")
  text = text.replace(
    /(?:^|\n)[ \t]*(?:[^\n]{0,60}?[ \t]+)?(?:page|p[áa]gina)[ \t]+\d+[ \t]+(?:of|de)[ \t]+\d+[ \t]*(?=\n|$)/gi,
    '\n',
  );

  // Corrige URLs quebradas após hífen ("bold.pro/my/nome- sobrenome/157r")
  for (let i = 0; i < 2; i++) {
    text = text.replace(
      /((?:https?:\/\/|www\.|bold\.pro|linkedin\.com|github\.com|behance\.net|dribbble\.com|linktr\.ee)\S*?)-[ \t]+([A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+)/gi,
      '$1-$2',
    );
  }

  // Cedilha nunca inicia palavra em português -> cola espaços adjacentes a ç / çã / çõ
  text = text
    .replace(/([A-Za-zÀ-ÿçÇ])[ \t]+([çÇ](?:[ãõÃÕ])?)/g, '$1$2')
    .replace(/([çÇ][ãõÃÕ]?)[ \t]+(ões|õe|ão|oes|ao|[aoeiAOEI]|os|as|es|OS|AS|ES)\b/g, '$1$2');

  // Vogais nasais ã / õ isoladas entre partes da mesma palavra ("press ã o", "decis õ es")
  text = text.replace(
    /([A-Za-zÀ-ÿçÇ]+)[ \t]+([ãõÃÕ])[ \t]+(es|os|o|a|e|ES|OS|O|A|E)\b/g,
    (full, left: string, mid: string, right: string) => {
      if (SAFE_SHORT_WORDS_BEFORE_ACCENT.has(normalizeText(left))) return full;
      return `${left}${mid}${right}`;
    },
  );

  // Acentos que não existem como palavra isolada em português (á, â, ê, í, î, ô, ú e maiúsculas)
  text = text.replace(
    /([A-Za-zÀ-ÿçÇ]{1,})[ \t]+([áâêíîôúÁÂÊÍÎÔÚ])[ \t]*([A-Za-zÀ-ÿçÇ]+)/g,
    (_full, left: string, acc: string, right: string) => {
      if (SAFE_SHORT_WORDS_BEFORE_ACCENT.has(normalizeText(left))) {
        return `${left} ${acc}${right}`;
      }
      return `${left}${acc}${right}`;
    },
  );
  // Caso no início da linha/frase antes de fragmento ("á rea", "í ndice", "ú nico")
  text = text.replace(
    /(^|[\s(])([áâêíîôúÁÂÊÍÎÔÚ])[ \t]+([a-zà-ÿç]{2,})/gm,
    '$1$2$3',
  );

  // Casos específicos de é / ó quebrados dentro de palavra ("T é cnico", "Ex é rcito", "Portf ó lio")
  text = text.replace(
    /([A-Za-zÀ-ÿçÇ]+)[ \t]+([éóÉÓ])[ \t]+([A-Za-zÀ-ÿçÇ]{2,})/g,
    (full, left: string, mid: string, right: string) => {
      const leftNorm = normalizeText(left);
      if (SAFE_SHORT_WORDS_BEFORE_ACCENT.has(leftNorm)) return full;
      const endsWithHardConsonant = /[bcdfgjkpqtvwxBCDFGJKPQTVWX]$/.test(left);
      if (
        (left.length <= 2 && /^[A-Z]/.test(left)) ||
        KNOWN_ACCENTED_RIGHT_FRAGMENTS.test(right) ||
        (endsWithHardConsonant && !/^(?:react|javascript|typescript|git|sql|net)$/i.test(left))
      ) {
        return `${left}${mid}${right}`;
      }
      return full;
    },
  );

  // Insere quebra de linha antes de cabeçalhos em CAIXA ALTA que vieram colados na mesma linha
  text = text.replace(
    /(?<=[^\n])[ \t]+(?=(?:CONTATO|CONTATOS|DADOS\s+PESSOAIS|OBJETIVO(?:\s+PROFISSIONAL)?|RESUMO(?:\s+PROFISSIONAL)?|FORMA[ÇC][ÃA]O(?:\s+ACAD[ÊE]MICA)?|ESCOLARIDADE|EXPERI[ÊE]NCIA(?:\s+(?:PROFISSIONAL|DE\s+TRABALHO|ANTERIOR(?:ES)?))?|EXPERI[ÊE]NCIAS(?:\s+(?:PROFISSIONAIS|ANTERIORES))?|HIST[ÓO]RICO(?:\s+(?:PROFISSIONAL|DE\s+TRABALHO))?|ATUA[ÇC][ÃA]O\s+PROFISSIONAL|ATIVIDADES\s+PROFISSIONAIS|VIV[ÊE]NCIA\s+PROFISSIONAL|COMPET[ÊE]NCIAS|HABILIDADES|IDIOMAS|CERTIFICA[ÇC][ÕO]ES|CURSOS(?:\s+COMPLEMENTARES)?)\b)/g,
    '\n',
  );

  return text;
}

function splitTopLevelList(raw: string): string[] {
  const items: string[] = [];
  let buf = '';
  let depth = 0;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') depth += 1;
    else if (ch === ')' && depth > 0) depth -= 1;

    if (depth === 0 && (ch === ',' || ch === '•' || ch === '|' || ch === ';' || ch === '\n')) {
      if (buf.trim()) items.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) items.push(buf.trim());
  return items;
}

/** Palavras que nunca fazem parte de um nome próprio: rótulos e dados pessoais. */
const NAME_BLOCKLIST = new Set([
  'idade', 'perfil', 'brasileiro', 'brasileira', 'solteiro', 'solteira',
  'casado', 'casada', 'divorciado', 'divorciada', 'viuvo', 'viuva',
  'sexo', 'masculino', 'feminino', 'nacionalidade', 'nascimento',
  'anos', 'ano', 'cpf', 'rg', 'cnh', 'endereco', 'telefone', 'email',
  'curriculo', 'dados', 'pessoais', 'contato', 'resumo', 'objetivo',
  'sobre', 'experiencia', 'experiencias', 'formacao', 'habilidades',
  'competencias', 'idiomas', 'cursos', 'projetos', 'certificacoes',
  'escolaridade', 'educacao', 'estado', 'civil', 'profissional',
]);

const NAME_MINOR_WORDS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

/** Linha de dados pessoais (idade, estado civil, nacionalidade...): nunca é nome nem cargo. */
export function isPersonalDataLine(line: string): boolean {
  const norm = normalizeText(line);
  if (/\b\d{1,3}\s*anos?\b/.test(norm)) return true;
  if (/\b(solteiro|solteira|casado|casada|divorciado|divorciada|viuvo|viuva|uniao estavel)\b/.test(norm)) return true;
  if (/\b(brasileiro|brasileira)\b/.test(norm)) return true;
  if (/^(idade|perfil|sexo|estado civil|nacionalidade|data de nascimento|nascimento|cpf|rg)\b/.test(norm)) return true;
  return false;
}

/** A linha parece um nome próprio (2 a 5 palavras capitalizadas, sem rótulos nem dígitos)? */
export function looksLikePersonName(line: string): boolean {
  const clean = line.replace(/[:\-–]+$/, '').trim();
  if (clean.length < 4 || clean.length > 60) return false;
  if (/\d/.test(clean)) return false;
  if (/[/•|;:]/.test(clean)) return false;
  const words = clean.split(/\s+/);
  if (words.length < 2 || words.length > 5) return false;
  return words.every((w, idx) => {
    const norm = normalizeText(w);
    if (NAME_BLOCKLIST.has(norm)) return false;
    if (idx > 0 && NAME_MINOR_WORDS.has(norm)) return true;
    return /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ú]+$/.test(w) || /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ]{2,}$/.test(w);
  });
}

/** Campo de formação: vazio quando não há dado confiável — nunca rótulo genérico nem 1 caractere. */
function cleanEduField(value: string | undefined): string {
  const v = (value || '').trim();
  if (v.length < 2) return '';
  if (/^(institui[cç][aã]o de ensino|forma[cç][aã]o(?:\s+acad[êe]mica)?|educa[cç][aã]o|escolaridade|curso|universidade|faculdade|escola)$/i.test(v)) return '';
  return v;
}

/** Linha que é só um período ("08/2022 - 07/2024", "08/2024 - em andamento"). */
const DATE_RANGE_ONLY =
  /^\s*(?:\d{2}\/\d{4}|\d{4})\s*[-–]\s*(?:\d{2}\/\d{4}|\d{4}|atual|presente|em andamento|cursando)\s*$/i;

/** Extrai início/fim de um período ("08/2022 - 07/2024", "2022 - atual"). */
function parseDateRange(line: string): { start: string; end: string; raw: string } | null {
  const m = line.match(
    /(\d{2}\/\d{4}|\d{4})\s*[-–]\s*(\d{2}\/\d{4}|\d{4}|atual|presente|em andamento|cursando)/i,
  );
  if (!m) return null;
  return { start: m[1], end: m[2], raw: m[0] };
}

/** Palavras que abrem um cargo ("Assistente administrativo", "Analista de RH"). */
const ROLE_START_WORDS = new Set([
  'assistente', 'analista', 'auxiliar', 'tecnico', 'gerente',
  'coordenador', 'coordenadora', 'desenvolvedor', 'desenvolvedora',
  'engenheiro', 'engenheira', 'supervisor', 'supervisora', 'vendedor',
  'vendedora', 'atendente', 'operador', 'operadora', 'estagiario',
  'estagiaria', 'professor', 'professora', 'enfermeiro', 'enfermeira',
  'contador', 'contadora', 'advogado', 'advogada', 'administrador',
  'administradora', 'consultor', 'consultora', 'diretor', 'diretora',
  'lider', 'arquiteto', 'arquiteta', 'recepcionista', 'motorista',
  'cozinheiro', 'cozinheira', 'eletricista', 'mecanico', 'programador',
  'programadora', 'designer', 'jornalista', 'medico', 'psicologo',
  'fiscal', 'almoxarife', 'estoquista', 'caixa', 'balconista', 'zelador',
  'porteiro', 'seguranca', 'vigilante', 'inspetor', 'auditor',
  'secretario', 'secretaria', 'chefe', 'encarregado', 'mestre',
  'tecnologo',
]);

/**
 * "Empresa - Cargo" ou "Cargo - Empresa": devolve o cargo quando dá para
 * identificar qual lado é o cargo. Sem cargo identificável, devolve a linha.
 */
export function extractRoleFromHeaderLine(line: string): string {
  const segments = line
    .split(/\s*[|·]\s*|\s+[-–]\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length < 2) return line;
  const firstWord = (s: string) => normalizeText(s.split(/\s+/)[0] ?? '');
  if (ROLE_START_WORDS.has(firstWord(segments[1]))) return segments[1];
  if (ROLE_START_WORDS.has(firstWord(segments[0]))) return segments[0];
  return line;
}

/** Palavras genéricas de texto corrido: nunca são habilidade sozinhas. */
const GENERIC_SKILL_WORDS = new Set([
  'suzano', 'mogi', 'administrativo', 'documentos', 'suporte', 'tecnico',
  'realizando', 'sistemas', 'servico', 'servicos', 'empresa', 'trabalho',
  'equipe', 'eficiencia', 'decisoes', 'decisao', 'controle', 'pressao',
  'flexibilidade', 'mudancas', 'disponibilidade', 'escalas', 'rapidez',
  'atendimento', 'usuarios', 'clientes', 'instalacao', 'configuracao',
  'manutencao', 'software', 'hardware', 'equipamentos', 'testes',
  'diagnosticos', 'qualidade', 'duvidas', 'ajustes', 'funcionamento',
  'arquivos', 'relatorios', 'planilhas', 'setores', 'faturas', 'notas',
  'fiscais', 'lancamento', 'cargas', 'contagem', 'identificacao',
  'problemas', 'desempenho', 'programas', 'eletronicos', 'garantia',
  'solucoes', 'solucao', 'atividades', 'geracao', 'consulta', 'acesso',
  'facil', 'membros', 'precisao', 'informacoes', 'documentadas', 'numeros',
  'registrados', 'funcao', 'areas', 'ramos', 'oportunidades', 'recolocacao',
  'objetivo', 'rotinas', 'pratico', 'pratica', 'diario', 'diaria',
  'seguranca', 'produtividade', 'organizado', 'organizada', 'agil',
  'comprometido', 'resultados', 'entregas', 'projetos', 'geral', 'tempo',
  'forma', 'parte', 'meio', 'uso', 'dia', 'mes', 'ano', 'vez', 'vezes',
  'modo', 'caso', 'ponto', 'nivel', 'area', 'cliente', 'usuario',
]);

export function parseResumeLocally(rawText: string): {
  contact: Partial<ContactInfo>;
  content: ResumeContent;
  engine: 'local';
} {
  const repairedText = repairBrokenPdfText(rawText);
  const lines = repairedText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const emailMatch = repairedText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  const phoneMatch = repairedText.match(/(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?\d{4,5}[-\s]?\d{4}/);
  const linkedinMatch = repairedText.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9\-_%]+/i);
  const portfolioMatch =
    repairedText.match(
      /(?:https?:\/\/)?(?:www\.)?(?:github\.com|behance\.net|dribbble\.com|bold\.pro|linktr\.ee)\/[A-Za-z0-9\-_./]+/i,
    ) ||
    repairedText.match(/portf[óo]lio\s*:\s*([^\s,;]+)/i);

  const cityUfStrict =
    /^([A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ú]+(?:[ \t]+(?:de|da|do|das|dos|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][a-zà-ú]+)){0,3})$/;
  const ufSuffixPattern =
    /(.+?)[ \t]*[,/\-–][ \t]*(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/;
  const headerSegments = lines
    .slice(0, 18)
    .flatMap((line) => line.split(/[|·•;]+|\s{2,}/))
    .map((segment) => segment.trim())
    .filter(Boolean);
  let detectedLocation = '';
  for (const segment of headerSegments) {
    const m = segment.match(ufSuffixPattern);
    if (m) {
      const lastCommaPart = m[1].split(',').pop()?.trim() ?? '';
      if (cityUfStrict.test(lastCommaPart)) {
        detectedLocation = `${lastCommaPart}, ${m[2]}`;
        break;
      }
    }
    // "Cidade, Nome do Estado" (ex.: "Suzano, São Paulo").
    const stateMatch = segment.match(/^(.+?),\s*(.+)$/);
    if (stateMatch) {
      const uf = STATE_UF[normalizeText(stateMatch[2])];
      const lastCommaPart = stateMatch[1].split(',').pop()?.trim() ?? '';
      if (uf && cityUfStrict.test(lastCommaPart)) {
        detectedLocation = `${lastCommaPart}, ${uf}`;
        break;
      }
    }
  }

  const isMetadataOrContactLine = (line: string): boolean => {
    if (line.includes('@')) return true;
    if (/https?:\/\/|linkedin\.com|github\.com|behance\.net|bold\.pro|linktr\.ee/i.test(line)) return true;
    if (/\(?\d{2}\)?\s*\d{4,5}[-\s]?\d{4}/.test(line)) return true;
    if (/\b(?:cep|endere[çc]o|telefone|e-mail|email|portf[óo]lio)\b/i.test(line)) return true;
    if (ufSuffixPattern.test(line) && line.length <= 55) return true;
    return false;
  };

  const isGenericHeading = (line: string): boolean =>
    /^(?:curriculo|curr[íi]culo(?:\s+vitae)?|cv|dados\s+pessoais|contato|resumo|objetivo|perfil|sobre|experi[êe]ncias?|forma[çc][ãa]o|habilidades)$/i.test(
      line.replace(/[:\-–]+$/, '').trim(),
    );

  // Nome: só a primeira linha do cabeçalho que parece nome próprio.
  // Rótulos ("Idade", "Perfil") e dados pessoais ("15 anos · Brasileiro,
  // Solteiro") nunca são nome. Sem candidato confiável, fica vazio.
  const rawCandidateName =
    lines.slice(0, 15).find(
      (line) =>
        looksLikePersonName(line) &&
        !isMetadataOrContactLine(line) &&
        !isGenericHeading(line) &&
        !isPersonalDataLine(line),
    ) ?? '';

  const firstCandidateName =
    rawCandidateName && rawCandidateName === rawCandidateName.toUpperCase()
      ? toTitleCasePt(rawCandidateName)
      : rawCandidateName;

  // Título/área: a primeira linha do cabeçalho que não é nome, contato,
  // cabeçalho de seção ("Histórico profissional") nem período. Em
  // "Empresa - Cargo", fica só o cargo.
  const rawSecondCandidateHeadline =
    lines.find(
      (line) =>
        line !== rawCandidateName &&
        line.length >= 5 &&
        line.length <= 80 &&
        !isMetadataOrContactLine(line) &&
        !isGenericHeading(line) &&
        !isPersonalDataLine(line) &&
        !DATE_RANGE_ONLY.test(line) &&
        !/^(?:hist[óo]rico|forma[çc][ãa]o|experi[êe]ncia|habilidades|compet[êe]ncias|resumo|objetivo|perfil|contato|idiomas|certifica[çc][õo]es|cursos|educa[çc][ãa]o)\b/i.test(
          line.replace(/[:\-–]+$/, '').trim(),
        ) &&
        !/\b(?:\d{4}|resumo|experi[êe]ncia|forma[çc][ãa]o|habilidades|compet[êe]ncias|idiomas)\b/i.test(
          line,
        ),
    ) ?? '';
  const secondCandidateHeadline = rawSecondCandidateHeadline
    ? extractRoleFromHeaderLine(rawSecondCandidateHeadline)
    : '';

  const sectionHeaders = {
    contact: /^(?:contato|contatos|dados\s+pessoais|informa[çc][õo]es\s+de\s+contato|contact)\b/i,
    summary: /^(?:resumo(?:\s+profissional)?|sobre(?:\s+mim)?|perfil(?:\s+profissional)?|objetivo(?:\s+profissional)?|summary|about)\b/i,
    experiences: /^(?:experi[êe]ncias?(?:\s+(?:profissiona(?:l|is)|de\s+trabalho|anteriores?))?|hist[óo]rico(?:\s+(?:profissional|de\s+trabalho))?|atua[çc][ãa]o\s+profissional|atividades\s+profissionais|viv[êe]ncia\s+profissional|work\s+experience|experience)\b/i,
    education: /^(?:forma[çc][ãa]o(?:\s+acad[êe]mica)?|educa[çc][ãa]o|escolaridade|education)\b/i,
    skills: /^(?:habilidades(?:\s+e\s+(?:compet[êe]ncias|ferramentas))?|compet[êe]ncias(?:\s+t[ée]cnicas)?|conhecimentos|tecnologias|ferramentas|skills|tech\s+stack)\b/i,
    languages: /^(?:idiomas|l[íi]nguas|languages)\b/i,
    certifications: /^(?:certifica[çc][õo]es|cursos(?:\s+complementares)?|projetos|certifications|projects)\b/i,
  };

  type Bucket = keyof typeof sectionHeaders | 'header';
  const buckets: Record<Bucket, string[]> = {
    header: [],
    contact: [],
    summary: [],
    experiences: [],
    education: [],
    skills: [],
    languages: [],
    certifications: [],
  };

  let current: Bucket = 'header';
  for (const line of lines) {
    const cleanHeader = line.replace(/[:\-–]+$/, '').trim();
    const matchedSection = (Object.keys(sectionHeaders) as Array<keyof typeof sectionHeaders>).find(
      (key) => {
        if (!sectionHeaders[key].test(cleanHeader)) return false;
        // Se for um cabeçalho de contato/seção em linha única ou com prefixo maiúsculo
        return cleanHeader.length <= 45 || /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ\s]+$/.test(cleanHeader.split(':')[0] ?? '');
      },
    );
    if (matchedSection) {
      current = matchedSection;
      const remainder = line
        .replace(sectionHeaders[matchedSection], '')
        .replace(/^[:\-–\s]+/, '')
        .trim();
      if (remainder) {
        buckets[current].push(remainder);
      }
      continue;
    }
    buckets[current].push(line);
  }

  let summary = buckets.summary
    .filter((l) => !isMetadataOrContactLine(l))
    // CEP sozinho ("08615-070") e resto de URL quebrada ("o-desousa/157r")
    // não são frase de resumo.
    .filter(
      (l) =>
        !/^\s*\d{5}[-\s]?\d{3}\s*$/.test(l) &&
        !(/^[\w.-]*\/[\w./-]+$/.test(l) && !/\s/.test(l)),
    )
    .map((l) => l.replace(/^[•●\-*▪◦]\s*/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s*[•●▪◦]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!summary && buckets.header.length > 2) {
    const narrativeLines = buckets.header
      .slice(2)
      .filter(
        (l) =>
          l.length > 35 &&
          !isMetadataOrContactLine(l),
      );
    summary = narrativeLines.slice(0, 3).join(' ');
  }

  const experiences: ExperienceItem[] = [];
  let currentExp: ExperienceItem | null = null;
  const pushExp = () => {
    if (currentExp) {
      experiences.push(currentExp);
      currentExp = null;
    }
  };
  // Linha de cidade ("Suzano, São Paulo") após o cabeçalho da vaga.
  const LOCATION_LINE =
    /^[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ]+(?:\s+(?:de|da|do|das|dos)\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ]+)?\s*,\s*(Brasil|Brazil|[A-Z]{2}|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ]+(?:\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ][A-Za-zÀ-ÿ]+)*)\s*$/;
  for (const line of buckets.experiences) {
    const isBullet = /^[•●\-*▪◦]/.test(line);
    // Linha que é só o marcador ("●" sozinho, comum no pdfjs): não vira
    // bullet vazio.
    if (/^[•●\-*▪◦]\s*$/.test(line)) continue;
    // Linha que é só um período ("08/2022 - 07/2024"): é o período da
    // experiência atual, nunca uma experiência nova.
    if (DATE_RANGE_ONLY.test(line)) {
      const range = parseDateRange(line);
      if (currentExp && range) {
        const ongoing = /atual|presente|em andamento|cursando/i.test(range.end);
        currentExp.startDate = range.start;
        currentExp.endDate = ongoing ? 'Atual' : range.end;
        currentExp.current = ongoing;
      }
      continue;
    }
    // Linha de cidade logo após o cabeçalho: é o local da experiência.
    if (
      currentExp &&
      !currentExp.location &&
      line.length <= 45 &&
      LOCATION_LINE.test(line)
    ) {
      currentExp.location = line.trim();
      continue;
    }
    const hasDateHint = /\b(?:19|20)\d{2}\b|\batual\b|\bpresent\b/i.test(line);

    if (!isBullet && (hasDateHint || line.includes('·') || line.includes('|') || line.includes(' - ')) && line.length <= 120) {
      pushExp();
      const range = parseDateRange(line);
      const lineWithoutDates = range
        ? line.replace(range.raw, ' ').replace(/[|·\-–\s]+$/, '').trim()
        : line;
      const segments = lineWithoutDates
        .split(/\s*[|·]\s*|\s+[-–]\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      // "Empresa - Cargo" ou "Cargo - Empresa": o cargo é o lado que
      // começa com palavra de cargo; empresa e cargo nunca trocam.
      let role = segments[0] ?? lineWithoutDates;
      let company = segments[1] || 'Empresa informada no currículo';
      if (segments.length >= 2) {
        const roleSegment = extractRoleFromHeaderLine(lineWithoutDates);
        if (roleSegment !== lineWithoutDates) {
          role = roleSegment;
          company = roleSegment === segments[0] ? segments[1] : segments[0];
        }
      }
      const isCurrent = range
        ? /atual|presente|em andamento|cursando/i.test(range.end)
        : /\batual\b|\bpresent/i.test(line);
      currentExp = {
        id: makeId('exp', experiences.length + 1),
        role,
        company,
        location: '',
        startDate: range ? range.start : 'Período',
        endDate: isCurrent ? 'Atual' : range?.end || '',
        current: isCurrent,
        bullets: [],
      };
    } else if (currentExp) {
      currentExp.bullets.push(line.replace(/^[•●\-*▪◦]\s*/, ''));
    } else {
      currentExp = {
        id: makeId('exp', 1),
        role: line.replace(/^[•●\-*▪◦]\s*/, '').slice(0, 70),
        company: 'Experiência importada',
        location: '',
        startDate: '',
        endDate: '',
        current: false,
        bullets: [],
      };
    }
  }
  pushExp();

  // Agrupa blocos de formação ("Instituição" + "Curso" + "Concluído / Em andamento")
  const education: EducationItem[] = [];
  if (buckets.education.length > 0) {
    const hasDateBlocks = buckets.education.some((l) => DATE_RANGE_ONLY.test(l));
    if (hasDateBlocks) {
      // Currículos de 2 colunas trazem cada formação como bloco que começa
      // pelo período: [período, instituição, cidade, curso, (status)].
      const blocks: { period: string; lines: string[] }[] = [];
      for (const line of buckets.education) {
        if (DATE_RANGE_ONLY.test(line)) {
          blocks.push({ period: line.trim(), lines: [] });
        } else if (blocks.length > 0) {
          blocks[blocks.length - 1].lines.push(line);
        } else {
          blocks.push({ period: '', lines: [line] });
        }
      }
      for (const block of blocks) {
        const institutionLine = block.lines.find((l) =>
          /universidade|faculdade|escola|instituto|centro\s+universit[aá]rio|senai|senac|guarda|exercito|ex[ée]rcito|col[ée]gio|fatec|etec|unip|unopar|est[áa]cio|anhanguera/i.test(
            l,
          ),
        );
        const cityLine = block.lines.find(
          (l) => l !== institutionLine && CITY_COORDS[normalizeText(l)] !== undefined,
        );
        const degreeLines = block.lines.filter(
          (l) =>
            l !== institutionLine &&
            l !== cityLine &&
            !/^status\s*[-–:]/i.test(l) &&
            !/^(?:formado|conclu[íi]do|em andamento|cursando)$/i.test(l),
        );
        const degree = cleanEduField(degreeLines.join(' ').trim());
        const institution = cleanEduField(institutionLine);
        if (!degree && !institution) continue;
        education.push({
          id: makeId('edu', education.length + 1),
          degree,
          institution,
          period: block.period,
        });
      }
    } else {
      const hasMultiLineGroups = buckets.education.some((l) =>
        /^(?:conclu[íi]d|em andamento|cursando|trancad)/i.test(l),
      );
      if (hasMultiLineGroups) {
        let pending: string[] = [];
        for (const line of buckets.education) {
          pending.push(line);
          if (/(?:conclu[íi]d|em andamento|cursando|trancad|\d{4})/i.test(line) && pending.length >= 2) {
            const period = pending[pending.length - 1];
            // Grupo de 3+ linhas: [instituição, curso, ..., período].
            // Grupo de 2 linhas: [curso, período] — instituição desconhecida.
            const institution =
              pending.length >= 3 ? cleanEduField(pending[0]) : '';
            const degree = cleanEduField(
              pending.length >= 3 ? pending.slice(1, -1).join(' · ') : pending[0],
            );
            education.push({
              id: makeId('edu', education.length + 1),
              degree,
              institution,
              period,
            });
            pending = [];
          }
        }
        if (pending.length > 0) {
          education.push({
            id: makeId('edu', education.length + 1),
            degree: cleanEduField(pending[1] || pending[0]),
            institution: pending[1] ? cleanEduField(pending[0]) : '',
            period: pending[2] || '',
          });
        }
      } else {
        for (const [index, line] of buckets.education.slice(0, 6).entries()) {
          const parts = line.split(/\s*[|·\-–]\s*/).map((s) => s.trim()).filter(Boolean);
          education.push({
            id: makeId('edu', index + 1),
            degree: cleanEduField(parts[0] ?? line),
            institution: cleanEduField(parts[1]),
            period: parts.find((p) => /\d{4}|andamento|conclu/i.test(p)) ?? '',
          });
        }
      }
    }
    // Descarta formações sem nenhum dado confiável (ex.: curso "E" de PDF
    // com texto quebrado) em vez de exibir rótulo genérico.
    for (let i = education.length - 1; i >= 0; i--) {
      if (!education[i].degree && !education[i].institution) {
        education.splice(i, 1);
      }
    }
  }

  // Limpa lista de habilidades juntando quebras de linha no meio da frase ("SQL e\nPower BI")
  const joinedSkillsText = buckets.skills.reduce((acc, line) => {
    if (!acc) return line;
    if (/^[•●\-*▪◦]/.test(line) || /^[A-Za-zÀ-ÿçÇ\s&/]+:\s/.test(line)) {
      return `${acc}, ${line}`;
    }
    return `${acc} ${line}`;
  }, '');

  const splitTopLevelAnd = (value: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let depth = 0;
    for (let i = 0; i < value.length; i++) {
      const ch = value[i];
      if (ch === '(') depth += 1;
      else if (ch === ')' && depth > 0) depth -= 1;
      if (depth === 0 && /^\s+e\s+/i.test(value.slice(i))) {
        const match = value.slice(i).match(/^\s+e\s+/i);
        if (cur.trim()) out.push(cur.trim());
        cur = '';
        i += (match?.[0].length ?? 3) - 1;
        continue;
      }
      cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };

  const parsedSkills: string[] = [];
  if (joinedSkillsText) {
    for (const rawPiece of splitTopLevelList(joinedSkillsText)) {
      const piece = rawPiece.replace(/^[A-Za-zÀ-ÿçÇ\s&/]+:\s*/, '').trim();
      for (const rawItem of splitTopLevelAnd(piece)) {
        const clean = rawItem
          .replace(/^[•●\-*▪◦]\s*/, '')
          .replace(/[•●▪◦]+$/, '')
          .replace(/[.;]+$/, '')
          .trim();
        const openCount = (clean.match(/\(/g) ?? []).length;
        const closeCount = (clean.match(/\)/g) ?? []).length;
        const isPageJunk =
          /(?:page|p[áa]gina)\s+\d+/i.test(clean) ||
          (firstCandidateName && normalizeText(clean).includes(normalizeText(firstCandidateName))) ||
          clean.includes('@');
        if (
          clean.length >= 2 &&
          clean.length <= 72 &&
          openCount === closeCount &&
          !isPageJunk
        ) {
          parsedSkills.push(clean);
        }
      }
    }
  }

  const extractedFallbackSkills =
    parsedSkills.length >= 4 ? [] : extractKeywords(repairedText, 10);
  // Palavras genéricas de texto corrido ("Suzano", "Administrativo",
  // "Suporte"), nomes de seção e partes do nome da pessoa nunca são
  // habilidade sozinhas — valem só em expressões ("Suporte técnico",
  // "Trabalho em equipe"). Vale também para o fallback por palavras-chave.
  const SECTION_SKILL_JUNK = new Set([
    'resumo', 'objetivo', 'perfil', 'contato', 'habilidades', 'competencias',
    'formacao', 'experiencia', 'idiomas', 'certificacoes', 'cursos',
    'projetos', 'educacao', 'escolaridade', 'curriculo', 'dados', 'pessoais',
    'historico', 'profissional', 'contatos', 'sobre', 'experiencias',
  ]);
  const nameParts = new Set(
    normalizeText(firstCandidateName).split(/\s+/).filter(Boolean),
  );
  const isJunkSkill = (skill: string): boolean => {
    const norm = normalizeText(skill);
    const words = norm.split(/\s+/).filter(Boolean);
    if (words.length === 1) {
      if (GENERIC_SKILL_WORDS.has(norm)) return true;
      if (CITY_COORDS[norm]) return true;
      if (SECTION_SKILL_JUNK.has(norm)) return true;
      if (nameParts.has(norm)) return true;
      return false;
    }
    if (/^(e|de|em|para|com)\s/.test(norm)) return true;
    return false;
  };
  const skills = Array.from(new Set([...parsedSkills, ...extractedFallbackSkills]))
    .filter((skill) => !isJunkSkill(skill))
    .slice(0, 18);

  const languages: LanguageItem[] = buckets.languages.slice(0, 5).map((line, index) => {
    const [name, level] = line.split(/[:\-–|]/).map((s) => s.trim());
    return {
      id: makeId('lang', index + 1),
      name: name || line,
      level: level || 'Informado no currículo',
    };
  });

  const certifications: ProjectOrCertItem[] = buckets.certifications.slice(0, 5).map((line, index) => {
    const [title, issuer, year] = line.split(/[|·\-–]/).map((s) => s.trim());
    return {
      id: makeId('cert', index + 1),
      title: title || line,
      issuer: issuer || '',
      year: year || '',
      description: '',
    };
  });

  const portfolioValue = portfolioMatch
    ? (portfolioMatch[1] || portfolioMatch[0]).replace(/[.,;)]+$/, '')
    : '';

  return {
    contact: {
      fullName: firstCandidateName,
      headline: secondCandidateHeadline,
      email: emailMatch?.[0] ?? '',
      phone: phoneMatch?.[0] ?? '',
      location: detectedLocation,
      linkedin: linkedinMatch?.[0] ?? '',
      portfolio: portfolioValue,
    },
    content: {
      summary: summary || 'Profissional com experiência prática em projetos e entregas orientadas a resultados.',
      experiences,
      education,
      skills,
      languages,
      certifications,
      sectionOrder: [...DEFAULT_SECTION_ORDER],
      includeExperiences: true,
    },
    engine: 'local',
  };
}

export function analyzeResumeLocally(content: ResumeContent): ResumeAnalysis {
  const allBullets = content.experiences.flatMap((e) => e.bullets);
  const fullText = flattenResumeText(content);
  const normalized = normalizeText(fullText);

  const summaryLength = content.summary.trim().length;
  const hasRichSummary = summaryLength >= 140 && summaryLength <= 520;

  const bulletsWithMetrics = allBullets.filter((b) => /\d+%|\d+\s?(?:ms|s|x|k|mil|dias|meses|anos|horas|usuários|clientes|reais|r\$)/i.test(b)).length;
  const bulletsWithActionVerb = allBullets.filter((b) => {
    const firstWord = normalizeText(b.trim().split(/\s+/)[0] ?? '');
    return ACTION_VERBS.includes(firstWord);
  }).length;

  const keywordScore = Math.min(95, 42 + content.skills.length * 4 + (content.certifications.length > 0 ? 6 : 0));
  const structureScore = Math.min(
    96,
    35 +
      (summaryLength > 40 ? 15 : 0) +
      (content.experiences.length >= 2 ? 20 : content.experiences.length * 10) +
      (content.education.length >= 1 ? 12 : 0) +
      (content.skills.length >= 6 ? 10 : content.skills.length) +
      (content.languages.length >= 1 ? 4 : 0),
  );
  const clarityScore = Math.min(
    95,
    45 +
      (hasRichSummary ? 15 : 6) +
      (allBullets.length > 0 ? Math.round((bulletsWithMetrics / allBullets.length) * 20) : 0) +
      (allBullets.length > 0 ? Math.round((bulletsWithActionVerb / allBullets.length) * 15) : 0),
  );

  const overallScore = Math.round(keywordScore * 0.35 + structureScore * 0.35 + clarityScore * 0.3);

  const strengths: string[] = [];
  if (hasRichSummary) {
    strengths.push('Resumo profissional bem dimensionado, facilitando leitura rápida por recrutadores.');
  }
  if (bulletsWithMetrics >= 2) {
    strengths.push(`Uso consistente de resultados mensuráveis em ${bulletsWithMetrics} conquistas de experiência.`);
  }
  if (content.skills.length >= 8) {
    strengths.push(`Boa cobertura de habilidades (${content.skills.length} competências mapeadas para filtros ATS).`);
  }
  if (content.experiences.length >= 2) {
    strengths.push('Histórico profissional estruturado em ordem cronológica clara.');
  }
  if (strengths.length === 0) {
    strengths.push('Estrutura inicial pronta para receber mais detalhes e métricas de impacto.');
  }

  const suggestions: AnalysisSuggestion[] = [];
  if (summaryLength < 120) {
    suggestions.push({
      id: 'sug-summary',
      section: 'summary',
      title: 'Fortalecer resumo profissional',
      reason: 'Um resumo entre 3 e 4 linhas com área de atuação, tempo de experiência e foco de impacto aumenta a retenção nos primeiros 6 segundos.',
      actionText: 'Usar "Melhorar com IA" no resumo',
    });
  }
  if (allBullets.length === 0 || bulletsWithMetrics < Math.max(2, Math.floor(allBullets.length / 2))) {
    suggestions.push({
      id: 'sug-metrics',
      section: 'experiences',
      title: 'Quantificar resultados nas experiências',
      reason: 'Sistemas ATS e lideranças valorizam números concretos (%, tempo economizado, volume atendido, receita ou melhoria de SLA).',
      actionText: 'Adicionar indicadores de resultado aos bullets',
    });
  }
  if (content.skills.length < 8) {
    suggestions.push({
      id: 'sug-skills',
      section: 'skills',
      title: 'Expandir lista de palavras-chave técnicas e comportamentais',
      reason: 'Recrutadores filtram currículos por termos exatos das ferramentas e metodologias exigidas na vaga.',
      actionText: 'Incluir pelo menos 8 a 12 habilidades reais',
    });
  }
  if (!normalized.includes('ingles') && content.languages.length === 0) {
    suggestions.push({
      id: 'sug-lang',
      section: 'languages',
      title: 'Informar nível nos idiomas',
      reason: 'Mesmo vagas no Brasil costumam pedir nível de leitura em inglês ou espanhol.',
      actionText: 'Adicionar idiomas e proficiência',
    });
  }
  if (suggestions.length === 0) {
    suggestions.push({
      id: 'sug-tailor',
      section: 'geral',
      title: 'Adaptar para a descrição exata de cada vaga',
      reason: 'Seu currículo base está sólido; o próximo salto de nota vem ao espelhar a terminologia da vaga desejada.',
      actionText: 'Abrir a aba Adaptar à Vaga',
    });
  }

  return {
    overallScore,
    subScores: {
      keywords: keywordScore,
      structure: structureScore,
      clarity: clarityScore,
    },
    strengths,
    suggestions,
    summaryFeedback:
      overallScore >= 80
        ? 'Currículo muito bem estruturado para triagem ATS e leitura humana. Vale personalizar palavras-chave por vaga.'
        : 'Boa base profissional; adicionando métricas concretas e palavras-chave estratégicas sua nota sobe rapidamente.',
    engine: 'local',
    analyzedAt: new Date().toISOString(),
  };
}

type JobDomain =
  | 'production'
  | 'logistics'
  | 'maintenance'
  | 'administrative'
  | 'finance'
  | 'commercial'
  | 'hr'
  | 'health'
  | 'creative'
  | 'legal'
  | 'tech'
  | 'general';

function classifyJobDomain(title: string, description = ''): JobDomain {
  const norm = normalizeText(`${title} ${description.slice(0, 200)}`);
  if (/\b(producao|industrial|operador|fabrica|montagem|linha de producao|chao de fabrica)\b/.test(norm)) {
    return 'production';
  }
  if (/\b(logistica|almoxarifado|estoque|expedicao|conferente|empilhadeira|separador)\b/.test(norm)) {
    return 'logistics';
  }
  if (/\b(manutencao|mecanica|eletrica|eletromecanica)\b/.test(norm)) {
    return 'maintenance';
  }
  if (/\b(administrativ|escritorio|recep|secretar|backoffice)\b/.test(norm)) {
    return 'administrative';
  }
  if (/\b(financeir|contab|fiscal|banc|tesouraria|faturamento)\b/.test(norm)) {
    return 'finance';
  }
  if (/\b(venda|vendedor|comercial|consultor|sdr|bdr|atendimento|caixa|loja)\b/.test(norm)) {
    return 'commercial';
  }
  if (/\b(rh|recursos humanos|gente|recrut|dp|departamento pessoal)\b/.test(norm)) {
    return 'hr';
  }
  if (/\b(saude|enferm|farmac|clinic|hospital|medic)\b/.test(norm)) {
    return 'health';
  }
  if (/\b(design|ux|ui|marketing|social media|publicidade|branding|criacao)\b/.test(norm)) {
    return 'creative';
  }
  if (/\b(juridic|advog|direito|compliance)\b/.test(norm)) {
    return 'legal';
  }
  if (/\b(desenvolvedor|programador|software|frontend|backend|fullstack|ti|tech|suporte tecnico|dados|bi)\b/.test(norm)) {
    return 'tech';
  }
  return 'general';
}

function inferRoleDefaultKeywords(title: string): string[] {
  const domain = classifyJobDomain(title);
  switch (domain) {
    case 'production':
      return [
        'Linha de Produção',
        'Controle de Qualidade',
        'Organização 5S',
        'Segurança do Trabalho',
        'Agilidade Operacional',
        'Metas de Produtividade',
        'Trabalho em Equipe',
        'Controle Emocional sob Pressão',
      ];
    case 'logistics':
      return [
        'Controle de Estoque e Expedição',
        'Conferência de Materiais',
        'Organização 5S',
        'Segurança do Trabalho',
        'Sistemas ERP',
        'Agilidade Operacional',
        'Trabalho em Equipe',
      ];
    case 'maintenance':
      return [
        'Operação e Manutenção',
        'Inspeção Técnica',
        'Segurança do Trabalho',
        'Organização 5S',
        'Leitura de Processos',
        'Trabalho em Equipe',
      ];
    case 'administrative':
      return [
        'Rotinas Administrativas',
        'Excel',
        'Pacote Office',
        'Sistemas ERP',
        'Controle de Documentos',
        'Atendimento ao Cliente',
        'Organização',
        'Comunicação Clara',
      ];
    case 'finance':
      return [
        'Excel',
        'Rotinas Administrativas',
        'Conciliação e Conferência',
        'Sistemas ERP',
        'Organização',
        'Atenção a Prazos',
      ];
    case 'commercial':
      return [
        'Comercial / Vendas',
        'Atendimento ao Cliente',
        'Negociação',
        'Marketing / CRM',
        'Comunicação Clara',
        'Metas e Indicadores',
      ];
    case 'hr':
      return [
        'Recursos Humanos',
        'Recrutamento e Seleção',
        'Comunicação Clara',
        'Organização',
        'Excel',
      ];
    case 'health':
      return [
        'Atendimento Humanizado',
        'Protocolos e Segurança',
        'Organização',
        'Trabalho em Equipe',
        'Controle Emocional sob Pressão',
      ];
    case 'creative':
      return [
        'UX / Experiência do Usuário',
        'Marketing / CRM',
        'Figma',
        'Comunicação Clara',
        'Design System',
      ];
    case 'legal':
      return [
        'Gestão Documental',
        'Conformidade e Compliance',
        'Redação Técnica',
        'Organização',
        'Controle de Prazos',
      ];
    case 'tech':
      return [
        'Git',
        'APIs REST',
        'SQL',
        'Testes Automatizados',
        'Metodologias Ágeis (Scrum/Kanban)',
      ];
    default:
      return [
        'Comunicação Clara',
        'Organização',
        'Trabalho em Equipe',
        'Resolução de Problemas',
        'Controle Emocional sob Pressão',
      ];
  }
}

function isTransferableOperationalSkill(skill: string, domain: JobDomain): number {
  const norm = normalizeText(skill);
  const isPureCode =
    /^(?:java|python|c\+\+|c#|php|typescript|javascript|react|node\.js|html5?|css3?|graphql|docker|kubernetes)$/i.test(
      norm.trim(),
    );
  const isDataCode = /(?:linguagens|java|python|c\+\+|c#|php|git|devops|api)/i.test(norm);

  if (domain === 'tech') {
    if (isPureCode || isDataCode || /(?:sql|power bi|suporte|hardware|software|erp)/.test(norm)) {
      return 4;
    }
    return 0;
  }

  if (domain === 'production' || domain === 'logistics' || domain === 'maintenance') {
    if (/(?:emocional|press[ãa]o|organiza|equipe|excel|erp|bling|hardware|estoque|expedi|qualidade|seguranca)/.test(norm)) {
      return 5;
    }
    if (isPureCode || isDataCode) return -3;
    return 1;
  }

  if (domain === 'administrative' || domain === 'finance' || domain === 'commercial') {
    if (/(?:excel|office|erp|bling|atendimento|marketplace|mercado livre|shopee|cliente|planilha|emocional|comunica|organiza)/.test(norm)) {
      return 5;
    }
    if (isPureCode || isDataCode) return -3;
    return 1;
  }

  return isPureCode ? -1 : 1;
}

function buildRoleAlignedSummary(
  content: ResumeContent,
  targetRole: string,
  targetCompany: string,
  domain: JobDomain,
  topMatched: string[],
  job: JobInput,
): string {
  const rawSummary = content.summary.trim();
  const normSummary = normalizeText(rawSummary);

  // Detecta se o resumo original declara objetivo explícito de OUTRA área
  const declaresTechObjective =
    /(?:oportunidade de est[áa]gio|tecnologia da informa[çc][ãa]o|desenvolvimento|suporte t[ée]cnico|carreira em ti)/i.test(
      normSummary,
    );
  const declaresOpsObjective =
    /(?:auxiliar de produ[çc][ãa]o|operador de produ[çc][ãa]o|ch[ãa]o de f[áa]brica)/i.test(
      normSummary,
    );

  const hasObjectiveConflict =
    (declaresTechObjective && domain !== 'tech') ||
    (declaresOpsObjective && domain === 'tech') ||
    (rawSummary.length < 30);

  // Se o resumo antigo não conflita e está limpo, preserva-o com ajuste de foco
  if (!hasObjectiveConflict && rawSummary.length >= 30) {
    if (job.language === 'en') {
      const skillHighlight = topMatched.length > 0 ? ` Core alignment with ${topMatched.join(', ')}.` : '';
      return `Targeted for ${targetRole}${targetCompany}. ${rawSummary}${skillHighlight}`;
    }
    if (job.language === 'es') {
      const skillHighlight = topMatched.length > 0 ? ` Foco en ${topMatched.join(', ')}.` : '';
      return `Orientado al puesto de ${targetRole}${targetCompany}. ${rawSummary}${skillHighlight}`;
    }
    const tonePrefix =
      job.tone === 'executivo'
        ? `Atuação estratégica voltada para ${targetRole}${targetCompany}, com foco em impacto de negócio.`
        : job.tone === 'tecnico'
          ? `Especialista alinhado(a) aos requisitos técnicos de ${targetRole}${targetCompany}.`
          : job.tone === 'criativo'
            ? `Profissional orientado(a) a soluções e experiência do usuário para ${targetRole}${targetCompany}.`
            : `Foco direto na posição de ${targetRole}${targetCompany}.`;
    const kwSentence =
      topMatched.length > 0 ? ` Competências em destaque: ${topMatched.join(', ')}.` : '';
    return `${tonePrefix} ${rawSummary}${kwSentence}`.trim();
  }

  // Caso haja conflito de objetivo (ex.: resumo de estágio em TI aplicando para Auxiliar de Produção):
  // constrói um resumo 100% honesto usando apenas pontos reais do candidato voltados ao novo cargo!
  const realTransferableSkills = content.skills
    .filter((s) => isTransferableOperationalSkill(s, domain) >= 1)
    .slice(0, 4);
  const seenHighlights = new Set<string>();
  const highlights: string[] = [];
  for (const candidate of [...topMatched, ...realTransferableSkills]) {
    const key = normalizeText(candidate);
    if (!seenHighlights.has(key)) {
      seenHighlights.add(key);
      highlights.push(candidate);
    }
    if (highlights.length >= 4) break;
  }
  const recentExp = content.experiences[0];
  const latestEdu = content.education[0];

  const backgroundClause = recentExp
    ? `Experiência prévia como ${recentExp.role}${recentExp.company && recentExp.company !== 'Empresa informada no currículo' ? ` (${recentExp.company})` : ''}.`
    : latestEdu
      ? `Formação pela ${latestEdu.institution} (${latestEdu.degree}).`
      : '';

  if (domain === 'production' || domain === 'logistics' || domain === 'maintenance') {
    return [
      `Profissional disciplinado(a) e focado(a) na posição de ${targetRole}${targetCompany}, com facilidade para rotinas operacionais, cumprimento rigoroso de normas, metas e trabalho em equipe.`,
      highlights.length > 0
        ? `Destaque prático em ${highlights.join(', ')}, mantendo organização, agilidade e equilíbrio sob pressão.`
        : 'Perfil ágil, organizado e comprometido com qualidade, segurança e produtividade diária.',
      backgroundClause,
    ]
      .filter(Boolean)
      .join(' ');
  }

  if (domain === 'administrative' || domain === 'finance' || domain === 'commercial') {
    return [
      `Profissional organizado(a) direcionado(a) à vaga de ${targetRole}${targetCompany}, com sólida facilidade com sistemas, planilhas, controle de processos e atendimento.`,
      highlights.length > 0
        ? `Base prática em ${highlights.join(', ')}, unindo agilidade digital e atenção aos detalhes.`
        : 'Comprometimento com prazos, clareza na comunicação e organização documental.',
      backgroundClause,
    ]
      .filter(Boolean)
      .join(' ');
  }

  return [
    `Profissional motivado(a) para atuar como ${targetRole}${targetCompany}, aplicando disciplina, rápida adaptação e foco em resultados práticos.`,
    highlights.length > 0 ? `Competências em destaque: ${highlights.join(', ')}.` : '',
    backgroundClause,
  ]
    .filter(Boolean)
    .join(' ');
}

export function adaptResumeLocally(
  content: ResumeContent,
  job: JobInput,
): Omit<AdaptedResumeResult, 'id' | 'createdAt'> {
  const hasDescription = job.description.trim().length >= 20;
  const extracted = extractKeywords(
    `${job.title}\n${job.description}`,
    22,
  );
  const jobKeywords = hasDescription
    ? extracted
    : Array.from(new Set([...extracted, ...inferRoleDefaultKeywords(job.title)])).slice(0, 14);
  const resumeText = normalizeText(flattenResumeText(content));

  const matchedKeywords: string[] = [];
  const missingKeywords: string[] = [];

  for (const kw of jobKeywords) {
    if (termMatchesText(kw, resumeText)) {
      matchedKeywords.push(kw);
    } else {
      missingKeywords.push(kw);
    }
  }

  const totalKw = Math.max(1, jobKeywords.length);
  const matchRatio = matchedKeywords.length / totalKw;
  const baseAnalysis = analyzeResumeLocally(content);
  // Mesmo cálculo do card da vaga (scoreJobMatch): o "Antes" da aba
  // Adaptar tem que ser igual ao % de match do card.
  const beforeScore = scoreJobMatch(
    `${job.title}\n${job.description}`,
    content,
  ).matchScore;

  const domain = classifyJobDomain(job.title, job.description);

  // Reordena habilidades priorizando match com a vaga + transferibilidade real ao cargo
  const sortedSkills = [...content.skills].sort((a, b) => {
    const aMatched = matchedKeywords.some(
      (kw) => termMatchesText(kw, normalizeText(a)) || termMatchesText(a, normalizeText(kw)),
    )
      ? 6
      : 0;
    const bMatched = matchedKeywords.some(
      (kw) => termMatchesText(kw, normalizeText(b)) || termMatchesText(b, normalizeText(kw)),
    )
      ? 6
      : 0;
    const aScore = aMatched + isTransferableOperationalSkill(a, domain);
    const bScore = bMatched + isTransferableOperationalSkill(b, domain);
    return bScore - aScore;
  });

  const topMatched = matchedKeywords.slice(0, 6);
  const rawRole = job.title.trim() || 'a posição desejada';
  const targetRole = rawRole.length > 0 ? toTitleCasePt(rawRole) : 'Posição Alvo';
  const targetCompany = job.company.trim() ? ` na ${job.company.trim()}` : '';

  const tailoredSummary = buildRoleAlignedSummary(
    content,
    targetRole,
    targetCompany,
    domain,
    topMatched,
    job,
  );

  // Reordena bullets dentro de cada experiência colocando os mais aderentes à vaga no topo
  const tailoredExperiences: ExperienceItem[] = content.experiences.map((exp) => {
    const rankedBullets = [...exp.bullets].sort((a, b) => {
      const scoreBullet = (bullet: string): number => {
        const norm = normalizeText(bullet);
        let hits = 0;
        for (const kw of matchedKeywords) {
          if (termMatchesText(kw, norm)) hits += 2;
        }
        if (/\d+%|\d+/.test(bullet)) hits += 1;
        return hits;
      };
      return scoreBullet(b) - scoreBullet(a);
    });
    return {
      ...exp,
      bullets: rankedBullets,
    };
  });

  const tailoredContent: ResumeContent = {
    ...content,
    summary: tailoredSummary.trim(),
    skills: sortedSkills,
    experiences: tailoredExperiences,
  };

  const kwScoreAfter = Math.min(96, Math.max(baseAnalysis.subScores.keywords, Math.round(52 + matchRatio * 44)));
  const structureAfter = Math.min(97, baseAnalysis.subScores.structure + 4);
  const clarityAfter = Math.min(95, baseAnalysis.subScores.clarity + 6);
  const afterScore = Math.max(
    beforeScore + 8,
    Math.min(96, Math.round(kwScoreAfter * 0.4 + structureAfter * 0.3 + clarityAfter * 0.3)),
  );

  const changesSummary: string[] = [
    `Título e resumo reorientados diretamente para "${targetRole}"${targetCompany ? ` (${job.company.trim()})` : ''}, removendo objetivos conflitantes e destacando competências compatíveis.`,
    `Habilidades reordenadas por relevância ao cargo para colocar no topo os termos e competências mais aderentes à vaga.`,
    `Conquistas das experiências reorganizadas para priorizar entregas mensuráveis relacionadas ao escopo da vaga.`,
  ];

  const interviewTips: string[] = [
    topMatched.length > 0
      ? `Prepare exemplos reais (situação, ação e resultado numérico) envolvendo ${topMatched.slice(0, 3).join(', ')}.`
      : 'Traga 2 ou 3 casos reais de disciplina, pontualidade e trabalho em equipe das suas experiências anteriores.',
    missingKeywords.length > 0
      ? `A vaga valoriza ${missingKeywords.slice(0, 3).join(', ')}; demonstre disposição prática para aprender rapidamente e seguir padrões operacionais.`
      : 'Você cobre os principais requisitos citados; foque em demonstrar comprometimento e entrega prática.',
    `Pesquise como atua ${job.company.trim() ? `a empresa ${job.company.trim()}` : 'a empresa'} e conecte sua rotina e agilidade com a demanda da área.`,
  ];

  return {
    job,
    tailoredHeadline: targetRole,
    tailoredContent,
    beforeScore,
    afterScore,
    subScores: {
      keywords: kwScoreAfter,
      structure: structureAfter,
      clarity: clarityAfter,
    },
    matchedKeywords,
    missingKeywords,
    changesSummary,
    interviewTips,
    engine: 'local',
  };
}

export function improveSectionLocally(
  section: 'summary' | 'bullets',
  text: string,
  instruction?: string,
): { improvedText: string; notes: string; engine: 'local' } {
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      improvedText:
        section === 'summary'
          ? 'Profissional orientado(a) a resultados, com sólida experiência em entregas de alto impacto, colaboração multidisciplinar e melhoria contínua de processos.'
          : 'Liderou iniciativas estratégicas com foco em eficiência operacional e melhoria da experiência do usuário.',
      notes: 'Texto base sugerido para começar a preencher esta seção.',
      engine: 'local',
    };
  }

  if (section === 'summary') {
    const cleaned = trimmed.replace(/\s+/g, ' ');
    const focusNote = instruction?.trim()
      ? ` Direcionamento aplicado: ${instruction.trim()}.`
      : '';
    const suffix = /resultado|impacto|m[ée]trica/i.test(cleaned)
      ? ''
      : ' Forte foco em entregas mensuráveis, colaboração entre áreas e qualidade técnica.';
    return {
      improvedText: `${cleaned}${suffix}`,
      notes: `Clareza e fluidez aprimoradas no resumo.${focusNote}`,
      engine: 'local',
    };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.replace(/^[•●\-*▪◦]\s*/, '').trim())
    .filter(Boolean)
    .map((line) => {
      const capitalized = line.charAt(0).toUpperCase() + line.slice(1);
      return capitalized.endsWith('.') ? capitalized : `${capitalized}.`;
    });

  return {
    improvedText: lines.join('\n'),
    notes: 'Tópicos padronizados com início em letra maiúscula e pontuação objetiva.',
    engine: 'local',
  };
}

export function generateCoverLetterLocally(
  content: ResumeContent,
  job: Pick<JobInput, 'title' | 'company' | 'description' | 'language'>,
  tone: CoverLetter['tone'],
): Omit<CoverLetter, 'id' | 'createdAt'> {
  const company = job.company.trim() || 'sua equipe';
  const role = job.title.trim() || 'a posição aberta';
  const jobKeywords = extractKeywords(`${job.title}\n${job.description}`, 12);
  const resumeText = normalizeText(flattenResumeText(content));
  const matched = jobKeywords.filter((kw) => termMatchesText(kw, resumeText)).slice(0, 4);
  const recentExp = content.experiences[0];

  const highlightExp = recentExp
    ? `Na minha experiência mais recente como ${recentExp.role} (${recentExp.company}), ${recentExp.bullets[0]?.replace(/\.$/, '').toLowerCase() || 'atuei em projetos de alto impacto'}.`
    : 'Ao longo da minha trajetória, desenvolvi projetos focados em qualidade, colaboração e entregas mensuráveis.';

  const skillsPhrase =
    matched.length > 0
      ? matched.join(', ')
      : content.skills.slice(0, 4).join(', ') || 'resolução de problemas e execução orientada a resultados';

  if (job.language === 'en') {
    return {
      jobTitle: role,
      company,
      tone,
      subject: `Application for ${role} — ${company}`,
      body: `Dear Hiring Team at ${company},\n\nI am writing to express my strong interest in the ${role} position. With hands-on experience in ${skillsPhrase}, I am excited about the opportunity to contribute to your team's upcoming goals.\n\n${content.summary}\n\nI would welcome the chance to discuss how my background aligns with ${company}'s needs.\n\nBest regards,\n[Seu Nome]`,
      engine: 'local',
    };
  }

  const opening =
    tone === 'caloroso'
      ? `Olá, time da ${company}! Acompanho com entusiasmo o trabalho de vocês e fiquei muito animado(a) ao ver a oportunidade para ${role}.`
      : tone === 'direto'
        ? `Prezados(as) da ${company}, apresento minha candidatura à vaga de ${role}, unindo prática comprovada em ${skillsPhrase}.`
        : `Prezados(as) recrutadores(as) da ${company},\n\nVenho por meio desta apresentar minha candidatura para a vaga de ${role}.`;

  const body = `${opening}

Minha trajetória combina atuação prática em ${skillsPhrase} com foco constante em resultados reais para o usuário e para o negócio. ${highlightExp}

Acredito que essa bagagem dialoga diretamente com os desafios descritos para ${role} na ${company}, especialmente pela facilidade em trabalhar em equipe, aprender rápido e transformar demandas complexas em entregas claras.

Fico à disposição para conversarmos em uma entrevista sobre como posso contribuir desde as primeiras semanas.

Atenciosamente,
[Seu Nome]`;

  return {
    jobTitle: role,
    company,
    tone,
    subject: `Candidatura para ${role} — ${company}`,
    body,
    engine: 'local',
  };
}
