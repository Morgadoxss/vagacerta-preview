import type { AccentPresetId, JobInput, TemplateId } from './types';

export type RgbTuple = [number, number, number];

export interface AccentPreset {
  id: AccentPresetId;
  name: string;
  primary: string;
  secondary: string;
  soft: string;
  border: string;
  dark: string;
  darkText: string;
  primaryRgb: RgbTuple;
  secondaryRgb: RgbTuple;
  softRgb: RgbTuple;
  borderRgb: RgbTuple;
  darkRgb: RgbTuple;
}

export type TemplateLayoutKind =
  | 'sidebar-left'
  | 'sidebar-right'
  | 'hero-dark'
  | 'hero-gradient'
  | 'timeline'
  | 'swiss-grid'
  | 'magazine-editorial'
  | 'modular-cards'
  | 'split-hero'
  | 'operational-grid'
  | 'academic-bands'
  | 'vertical-rail'
  | 'accent-bar'
  | 'editorial-serif'
  | 'compact-grid'
  | 'minimal-zen'
  | 'apprentice-focus'
  | 'single-column-ats'
  | 'showcase-hero'
  | 'milestone-cards'
  | 'soft-editorial'
  | 'dashboard-panels'
  | 'centered-clean'
  | 'vivid-topbar'
  | 'boardroom-serif'
  | 'skills-panel'
  | 'journey-rail'
  | 'identity-card'
  | 'ats-table';

export type TemplateGroupFilter =
  | 'todos'
  | 'colunas'
  | 'destaque'
  | 'modernos'
  | 'classicos';

export interface ResumeTemplateMeta {
  id: TemplateId;
  name: string;
  category: string;
  group: Exclude<TemplateGroupFilter, 'todos'>;
  tagline: string;
  layoutKind: TemplateLayoutKind;
  recommendedFor: string;
}

export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: 'azul',
    name: 'Azul Elétrico',
    primary: '#2563EB',
    secondary: '#0891B2',
    soft: '#EFF6FF',
    border: '#BFDBFE',
    dark: '#0F172A',
    darkText: '#1E3A8A',
    primaryRgb: [37, 99, 235],
    secondaryRgb: [8, 145, 178],
    softRgb: [239, 246, 255],
    borderRgb: [191, 219, 254],
    darkRgb: [15, 23, 42],
  },
  {
    id: 'marinho',
    name: 'Marinho Executivo',
    primary: '#1E3A8A',
    secondary: '#3B82F6',
    soft: '#EEF2FF',
    border: '#C7D2FE',
    dark: '#0B132B',
    darkText: '#172554',
    primaryRgb: [30, 58, 138],
    secondaryRgb: [59, 130, 246],
    softRgb: [238, 242, 255],
    borderRgb: [199, 210, 254],
    darkRgb: [11, 19, 43],
  },
  {
    id: 'esmeralda',
    name: 'Verde Esmeralda',
    primary: '#059669',
    secondary: '#0D9488',
    soft: '#ECFDF5',
    border: '#A7F3D0',
    dark: '#064E3B',
    darkText: '#065F46',
    primaryRgb: [5, 150, 105],
    secondaryRgb: [13, 148, 136],
    softRgb: [236, 253, 245],
    borderRgb: [167, 243, 208],
    darkRgb: [6, 78, 59],
  },
  {
    id: 'roxo',
    name: 'Violeta Criativo',
    primary: '#7C3AED',
    secondary: '#EC4899',
    soft: '#F5F3FF',
    border: '#DDD6FE',
    dark: '#2E1065',
    darkText: '#4C1D95',
    primaryRgb: [124, 58, 237],
    secondaryRgb: [236, 72, 153],
    softRgb: [245, 243, 255],
    borderRgb: [221, 214, 254],
    darkRgb: [46, 16, 101],
  },
  {
    id: 'grafite',
    name: 'Grafite Cobalto',
    primary: '#334155',
    secondary: '#0284C7',
    soft: '#F8FAFC',
    border: '#CBD5E1',
    dark: '#0F172A',
    darkText: '#1E293B',
    primaryRgb: [51, 65, 85],
    secondaryRgb: [2, 132, 199],
    softRgb: [248, 250, 252],
    borderRgb: [203, 213, 225],
    darkRgb: [15, 23, 42],
  },
  {
    id: 'borgonha',
    name: 'Borgonha Nobre',
    primary: '#9F1239',
    secondary: '#D97706',
    soft: '#FFF1F2',
    border: '#FECDD3',
    dark: '#4C0519',
    darkText: '#881337',
    primaryRgb: [159, 18, 57],
    secondaryRgb: [217, 119, 6],
    softRgb: [255, 241, 242],
    borderRgb: [254, 205, 211],
    darkRgb: [76, 5, 25],
  },
  {
    id: 'terracota',
    name: 'Terracota Moderna',
    primary: '#C2410C',
    secondary: '#EA580C',
    soft: '#FFF7ED',
    border: '#FED7AA',
    dark: '#431407',
    darkText: '#9A3412',
    primaryRgb: [194, 65, 12],
    secondaryRgb: [234, 88, 12],
    softRgb: [255, 247, 237],
    borderRgb: [254, 215, 170],
    darkRgb: [67, 20, 7],
  },
  {
    id: 'petroleo',
    name: 'Azul Petróleo',
    primary: '#0E7490',
    secondary: '#0284C7',
    soft: '#ECFEFF',
    border: '#A5F3FC',
    dark: '#083344',
    darkText: '#155E75',
    primaryRgb: [14, 116, 144],
    secondaryRgb: [2, 132, 199],
    softRgb: [236, 254, 255],
    borderRgb: [165, 243, 252],
    darkRgb: [8, 51, 68],
  },
];

export const RESUME_TEMPLATES: ResumeTemplateMeta[] = [
  {
    id: 'lateral',
    name: 'Sidebar Moderna',
    category: '2 Colunas',
    group: 'colunas',
    tagline: 'Coluna lateral colorida com contatos, habilidades e idiomas + corpo limpo.',
    layoutKind: 'sidebar-left',
    recommendedFor: 'Administrativo, Escritório, Bancos e Vagas Gerais',
  },
  {
    id: 'industrial',
    name: 'Operacional Pro',
    category: 'Produção & Indústria',
    group: 'modernos',
    tagline: 'Faixas estruturadas de alta legibilidade destacando turno, processos e matriz técnica.',
    layoutKind: 'operational-grid',
    recommendedFor: 'Auxiliar de Produção, Fábrica, Manutenção e Operações',
  },
  {
    id: 'executivo',
    name: 'Executivo Nobre',
    category: 'Liderança',
    group: 'destaque',
    tagline: 'Topo escuro contrastado com barra de destaque e seções de alto impacto.',
    layoutKind: 'hero-dark',
    recommendedFor: 'Gestão, Coordenação, Bancos e Cargos Estratégicos',
  },
  {
    id: 'futurista',
    name: 'Tech Futurista',
    category: 'Inovação',
    group: 'destaque',
    tagline: 'Banner superior vibrante com badges técnicos e leitura orientada a stack.',
    layoutKind: 'hero-gradient',
    recommendedFor: 'TI, Software, Dados, Produto e Engenharia',
  },
  {
    id: 'criativo',
    name: 'Estúdio Criativo',
    category: 'Editorial 2 Col.',
    group: 'colunas',
    tagline: 'Sidebar à direita contrastada com card de resumo em destaque e chips.',
    layoutKind: 'sidebar-right',
    recommendedFor: 'Design, Marketing, Conteúdo, UX e Comunicação',
  },
  {
    id: 'timeline',
    name: 'Linha do Tempo',
    category: 'Progressão',
    group: 'modernos',
    tagline: 'Eixo vertical com marcadores visuais conectando cada conquista profissional.',
    layoutKind: 'timeline',
    recommendedFor: 'RH, Saúde, Educação e Trajetórias em Evolução',
  },
  {
    id: 'cards',
    name: 'Modular Cards',
    category: 'Cartões',
    group: 'modernos',
    tagline: 'Seções separadas em blocos com bordas suaves e leitura imediata estilo dashboard.',
    layoutKind: 'modular-cards',
    recommendedFor: 'Comercial, Produto, Operações Digitais e Portfólios',
  },
  {
    id: 'faixa',
    name: 'Faixa Split',
    category: 'Topo Bipartido',
    group: 'destaque',
    tagline: 'Cabeçalho dividido em duas zonas contrastadas com grid lateral para habilidades.',
    layoutKind: 'split-hero',
    recommendedFor: 'Logística, Estoque, Varejo e Equipes Operacionais',
  },
  {
    id: 'editorial',
    name: 'Revista Editorial',
    category: 'Editorial',
    group: 'classicos',
    tagline: 'Título dramático estilo revista, subtítulo em linha de apoio e colunas equilibradas.',
    layoutKind: 'magazine-editorial',
    recommendedFor: 'Jornalismo, Redação, Comunicação e Marketing',
  },
  {
    id: 'suico',
    name: 'Grade Suíça',
    category: 'Modular',
    group: 'colunas',
    tagline: 'Diagramação inspirada no design suíço com coluna esquerda para títulos.',
    layoutKind: 'swiss-grid',
    recommendedFor: 'Arquitetura, Consultoria, Engenharia e Projetos',
  },
  {
    id: 'bicolor',
    name: 'Bicolor Lateral',
    category: 'Faixa Vertical',
    group: 'colunas',
    tagline: 'Faixa vertical bicolor contínua na borda com cabeçalho aberto e blocos limpos.',
    layoutKind: 'vertical-rail',
    recommendedFor: 'Atendimento, Vendas, Comercial e Primeiro Emprego',
  },
  {
    id: 'academico',
    name: 'Acadêmico Nobre',
    category: 'Institucional',
    group: 'classicos',
    tagline: 'Faixas horizontais sutis, foco em formação acadêmica, cursos e trajetória formal.',
    layoutKind: 'academic-bands',
    recommendedFor: 'Estágios, Ensino, Pesquisa e Processos Institucionais',
  },
  {
    id: 'moderno',
    name: 'Barra Clean',
    category: 'ATS Moderno',
    group: 'modernos',
    tagline: 'Cabeçalho claro com barra lateral de destaque e pílulas sutis.',
    layoutKind: 'accent-bar',
    recommendedFor: 'Portais Gupy/LinkedIn e Processos Seletivos Automatizados',
  },
  {
    id: 'classico',
    name: 'Clássico Editorial',
    category: 'Tradicional',
    group: 'classicos',
    tagline: 'Tipografia serifada atemporal, nome centralizado e linhas duplas clássicas.',
    layoutKind: 'editorial-serif',
    recommendedFor: 'Jurídico, Finanças, Contabilidade e Auditoria',
  },
  {
    id: 'compacto',
    name: 'Compacto Pro',
    category: 'Alta Densidade',
    group: 'destaque',
    tagline: 'Máximo aproveitamento de espaço em grid organizado sem perder leveza.',
    layoutKind: 'compact-grid',
    recommendedFor: 'Currículos extensos em 1 página objetiva',
  },
  {
    id: 'minimalista',
    name: 'Minimalista Zen',
    category: 'Essencial',
    group: 'classicos',
    tagline: 'Tipografia elegante com máximo respiro e foco absoluto no conteúdo.',
    layoutKind: 'minimal-zen',
    recommendedFor: 'Pesquisa, Produto, Estratégia e Perfis Sêniores',
  },
  {
    id: 'aprendiz',
    name: 'Primeiro Emprego',
    category: 'Entrada & Aprendiz',
    group: 'modernos',
    tagline: 'Objetivo em destaque e formação em primeiro plano, feito para quem está começando.',
    layoutKind: 'apprentice-focus',
    recommendedFor: 'Jovem Aprendiz, Primeiro Emprego, Estágio',
  },
  {
    id: 'ats',
    name: 'ATS Clean',
    category: 'Coluna Única ATS',
    group: 'modernos',
    tagline: 'Coluna única limpa, sem fundos coloridos, com máxima compatibilidade com sistemas ATS.',
    layoutKind: 'single-column-ats',
    recommendedFor: 'Portais ATS (Gupy, LinkedIn, Indeed) e triagens automáticas',
  },
  {
    id: 'vitrine',
    name: 'Vitrine Pro',
    category: 'Cabeçalho Grande',
    group: 'destaque',
    tagline: 'Cabeçalho grande com nome e contato em linha e corpo em 2 colunas.',
    layoutKind: 'showcase-hero',
    recommendedFor: 'Comercial, Vendas, Atendimento e Perfis de Destaque',
  },
  {
    id: 'trilha',
    name: 'Trilha de Carreira',
    category: 'Marcos Numerados',
    group: 'modernos',
    tagline: 'Cada experiência como um cartão numerado em sequência, contando a evolução da carreira.',
    layoutKind: 'milestone-cards',
    recommendedFor: 'Trajetórias em Evolução, Promoções Internas e Carreiras Longas',
  },
  {
    id: 'sereno',
    name: 'Sereno Editorial',
    category: 'Editorial Suave',
    group: 'classicos',
    tagline: 'Regras finas, small caps, títulos serifados e tons suaves de leitura calma.',
    layoutKind: 'soft-editorial',
    recommendedFor: 'Jurídico, Educação, Saúde e Perfis Institucionais',
  },
  {
    id: 'painel',
    name: 'Painel Executivo',
    category: 'Dashboard',
    group: 'destaque',
    tagline: 'Faixa superior escura com painéis organizados e chips de habilidades em destaque.',
    layoutKind: 'dashboard-panels',
    recommendedFor: 'Gestão, Liderança, Operações e Cargos Executivos',
  },
  {
    id: 'essencial',
    name: 'Essencial Puro',
    category: 'Limpo & Direto',
    group: 'classicos',
    tagline: 'Nome centralizado, títulos em caixa alta com filetes laterais e quase nenhuma cor — só conteúdo.',
    layoutKind: 'centered-clean',
    recommendedFor: 'Pesquisa, Estratégia, Perfis Sêniores e Processos Rigorosos',
  },
  {
    id: 'viva',
    name: 'Viva Criativo',
    category: 'Cor & Energia',
    group: 'modernos',
    tagline: 'Barra superior em degradê, pílulas de contato e resumo em destaque com cor contida.',
    layoutKind: 'vivid-topbar',
    recommendedFor: 'Design, Marketing, Conteúdo, Social Media e Comunicação',
  },
  {
    id: 'sobrio',
    name: 'Sóbrio Executivo',
    category: 'Alta Gestão',
    group: 'destaque',
    tagline: 'Faixa escura com nome serifado centralizado e regra dupla — sobriedade de diretoria.',
    layoutKind: 'boardroom-serif',
    recommendedFor: 'Diretoria, Presidência, Conselho e Alta Gestão',
  },
  {
    id: 'foco',
    name: 'Foco em Habilidades',
    category: 'Skills em Destaque',
    group: 'modernos',
    tagline: 'Painel de competências em grade de duas colunas logo após o cabeçalho, antes do histórico.',
    layoutKind: 'skills-panel',
    recommendedFor: 'Suporte Técnico, Help Desk, Operações e Perfis Técnicos',
  },
  {
    id: 'jornada',
    name: 'Jornada Profissional',
    category: 'Linha do Tempo',
    group: 'modernos',
    tagline: 'Cada experiência com selo de data na trilha vertical, contando a evolução ano a ano.',
    layoutKind: 'journey-rail',
    recommendedFor: 'Carreiras Longas, Promoções Internas e Analistas Sêniores',
  },
  {
    id: 'cartao',
    name: 'Cartão Pessoal',
    category: 'Identidade',
    group: 'destaque',
    tagline: 'Cabeçalho em cartão com degradê, iniciais em destaque e contatos — marca pessoal forte.',
    layoutKind: 'identity-card',
    recommendedFor: 'Freelancers, Autônomos, Consultores e Profissionais Liberais',
  },
  {
    id: 'atspro',
    name: 'ATS Pro',
    category: 'ATS Avançado',
    group: 'modernos',
    tagline: 'Só preto e cinza, nome em caixa alta e títulos com filete — máxima leitura por sistemas ATS.',
    layoutKind: 'ats-table',
    recommendedFor: 'Portais ATS, Grandes Empresas e Triagens Automatizadas',
  },
];

export function getAccentPreset(id?: string): AccentPreset {
  return ACCENT_PRESETS.find((preset) => preset.id === id) ?? ACCENT_PRESETS[0];
}

export function getTemplateMeta(id?: string): ResumeTemplateMeta {
  return RESUME_TEMPLATES.find((tpl) => tpl.id === id) ?? RESUME_TEMPLATES[0];
}

export interface StyleRecommendation {
  template: TemplateId;
  accent: AccentPresetId;
  reason: string;
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Recommends a visually tailored layout template and accent color palette
 * based on the target role, company, and optional description.
 */
export function recommendStyleForJob(
  job: Pick<JobInput, 'title' | 'company' | 'description'>
): StyleRecommendation {
  const titleNorm = normalizeForMatch(job.title || '');
  const companyNorm = normalizeForMatch(job.company || '');
  const fullNorm = normalizeForMatch(
    `${job.title || ''} ${job.company || ''} ${job.description || ''}`
  );

  // 0. Jovem Aprendiz, primeiro emprego e vagas de entrada — em primeiro
  // lugar para nenhuma regra genérica engolir o termo (ex.: a regra 1
  // casa 'producao' em "Aprendiz de Produção" e a regra 7 casa 'estagio')
  if (/(\bjovem aprendiz\b|\bprimeiro emprego\b|\baprendiz\b)/.test(titleNorm)) {
    return {
      template: 'aprendiz',
      accent: 'esmeralda',
      reason:
        'Primeiro Emprego em Verde Esmeralda — objetivo e formação em destaque, feito para quem está começando e quer mostrar potencial.',
    };
  }

  // 1. Produção, indústria, fábrica, montagem e manutenção (antes de genéricos como "auxiliar")
  if (
    /(\bproducao|\bindustrial|\boperador|\bfabrica|\bmontagem|\bmanutencao|\bmaquinas|\blinha de producao|\bchao de fabrica)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'industrial',
      accent: 'petroleo',
      reason:
        'Operacional Pro em Azul Petróleo — layout de alta legibilidade que destaca habilidades práticas, disciplina operacional e agilidade.',
    };
  }

  // 2. Logística, estoque, almoxarifado e expedição
  if (
    /(\blogistica|\balmoxarifado|\bestoque|\bexpedicao|\bconferente|\bmotorista|\bentregador|\bseparador)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'faixa',
      accent: 'terracota',
      reason:
        'Faixa Split em Terracota Moderna — topo bipartido com destaque para operações, prazos e organização logística.',
    };
  }

  // 2b. Ilustração, motion e direção de arte — criativo com cor contida
  if (
    /(\bilustra|\bmotion|\banima|\bdesigner grafico|\bdiretor de arte|\bdiagramador)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'viva',
      accent: 'roxo',
      reason:
        'Viva Criativo em Violeta Criativo — cor contida e energia visual para portfólios criativos sem perder a leitura.',
    };
  }

  // 3. Design, UX/UI e criação visual
  if (/(\bdesign|\bux\b|\bui\b|\bproduto digital|\bbranding)/.test(titleNorm)) {
    return {
      template: 'criativo',
      accent: 'roxo',
      reason:
        'Estúdio Criativo em Violeta Criativo para destacar repertório e projetos com personalidade.',
    };
  }

  // 4. Jornalismo, redação, comunicação e marketing de conteúdo
  if (
    /(\bjornalis|\beditorial\b|\bcomunicacao|\bmarketing|\bsocial media|\bpublicidade|\bredator|\bconteudo)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'editorial',
      accent: 'borgonha',
      reason:
        'Revista Editorial em Borgonha Nobre — visual de publicação que valoriza comunicação, narrativa e projetos.',
    };
  }

  // 5. Tecnologia, software, dados e suporte técnico
  if (
    /(\bdesenvolvedor|\bdeveloper|\bsoftware|\bfrontend|\bbackend|\bfull[\s-]?stack|\bdevops|\bcloud\b|\bdados\b|\bdata\b|\banalytics|\bengenheir[oa] de software|\bengenheir[oa] de dados|\bti\b|\bsuporte tecnico|\bqa\b|\binfraestrutura|\bseguranca da informacao|\bia\b|\binteligencia artificial)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'futurista',
      accent: 'azul',
      reason:
        'Tech Futurista em Azul Elétrico para dar destaque imediato às suas competências técnicas e stack.',
    };
  }

  // 5b. Suporte ao usuário, help desk e service desk — competências em primeiro plano
  if (
    /(\bhelp desk|\bservice desk|\btecnico de suporte|\bsuporte ao usuario|\bsuporte tecnico ao usuario)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'foco',
      accent: 'azul',
      reason:
        'Foco em Habilidades em Azul Elétrico — painel de competências em destaque para mostrar o que você sabe resolver.',
    };
  }

  // 6. Jurídico, contabilidade, auditoria e finanças tradicionais
  if (
    /(\badvogad|\bjuridic|\bdireito\b|\bcompliance|\bcontabil|\bcontador|\bauditor|\bfiscal\b|\bcontroladoria|\beconomista|\btesouraria)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'classico',
      accent: 'marinho',
      reason:
        'Clássico Editorial em Marinho Executivo para transmitir sobriedade, rigor e credibilidade.',
    };
  }

  // 7. Acadêmico, docência, pesquisa e estágio universitário
  if (/(\bprofessor|\bdocente|\bpesquisador|\bacademic|\bestagio\b|\btrainee\b)/.test(titleNorm)) {
    return {
      template: 'academico',
      accent: 'marinho',
      reason:
        'Acadêmico Nobre em Marinho Executivo — organização formal que valoriza formação, cursos e base técnica.',
    };
  }

  // 7b. Presidência e alta direção — sobriedade de diretoria
  if (
    /(\bpresidente\b|\bceo\b|\bcfo\b|\bcto\b|\bdiretor executivo\b|\bdiretor geral\b|\bchief\b)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'sobrio',
      accent: 'marinho',
      reason:
        'Sóbrio Executivo em Marinho Executivo — faixa escura e tipografia serifada para transmitir autoridade e credibilidade.',
    };
  }

  // 8. Liderança, diretoria e gerência
  if (
    /(\bdiretor|\bgerente|\bcoordenador|\bhead\b|\bsupervisor|\blider|\bgestor|\bsuperintendente|\bexecutivo)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'executivo',
      accent: /(\bvarejo|\bcomercial\b|\bvendas\b|\bluxo\b|\bmoda\b)/.test(fullNorm)
        ? 'borgonha'
        : 'marinho',
      reason:
        'Executivo Nobre com cabeçalho contrastado de liderança para destacar resultados e gestão.',
    };
  }

  // 9. Comercial, vendas e atendimento
  if (/(\bvendas|\bvendedor|\bcomercial|\batendimento|\brecepcao|\bcaixa\b|\bconsultor de vendas|\bsdr\b)/.test(titleNorm)) {
    return {
      template: 'bicolor',
      accent: 'terracota',
      reason:
        'Bicolor Lateral em Terracota Moderna — presença marcante e leitura ágil para atendimento e metas comerciais.',
    };
  }

  // 10. Saúde, RH, Pessoas e Ambiental
  if (
    /(\brh\b|\brecursos humanos|\bgente\b|\btalentos\b|\brecrutamento|\bpsicolog|\benferm|\bmedic|\bsaude\b|\bfarmac|\bnutri|\bpedagog|\bsocial\b|\bambiental|\bsustentab)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'timeline',
      accent: 'esmeralda',
      reason:
        'Linha do Tempo em Verde Esmeralda para valorizar a evolução da sua jornada profissional.',
    };
  }

  // 10b. Analistas e especialistas sêniores — jornada de carreira em
  // destaque. Fica ANTES da regra 11: "consultor sênior" cairia no
  // genérico de consultoria/engenharia se a 11 viesse primeiro.
  if (/(\banalista senior|\bespecialista senior|\bconsultor senior)/.test(titleNorm)) {
    return {
      template: 'jornada',
      accent: 'grafite',
      reason:
        'Jornada Profissional em Grafite Cobalto — cada experiência com seu selo de data, contando a evolução da sua carreira.',
    };
  }

  // 10c. Freelancers, autônomos e consultores independentes — marca
  // pessoal. Também antes da regra 11, pelo mesmo motivo: "consultor
  // independente" é identidade de freela, não consultoria de projetos.
  if (/(\bfreelancer|\bfreela\b|\bautonomo|\bconsultor independente|\bmei\b)/.test(titleNorm)) {
    return {
      template: 'cartao',
      accent: 'terracota',
      reason:
        'Cartão Pessoal em Terracota Moderna — cabeçalho em cartão de identidade para vender a sua marca pessoal.',
    };
  }

  // 11. Engenharia, arquitetura e projetos estruturados
  if (
    /(\barquitet|\bengenheir|\bcivil\b|\bmecan|\beletric|\bconsultor|\bprojetos\b|\bpmo\b)/.test(
      titleNorm
    )
  ) {
    return {
      template: 'suico',
      accent: 'grafite',
      reason:
        'Grade Suíça em Grafite Cobalto pela precisão modular e leitura técnica impecável.',
    };
  }

  // 12. Administrativo, bancos/fintechs, escritório e backoffice
  if (
    /(\badministrativ|\bescritorio|\bsecretar|\bbackoffice|\boperacoes|\bcobranca|\bfaturamento|\bfinanceiro|\bauxiliar|\bassistente)/.test(
      titleNorm
    )
  ) {
    const isFinanceCompany =
      /(\bbanco|\bc6\b|\bitau|\bbradesco|\bsantander|\bnubank|\binter\b|\bbtg\b|\bxp\b|\bsafra|\bcaixa\b|\bsicoob|\bsicredi|\bfintech|\bfinanc)/.test(
        `${titleNorm} ${companyNorm}`
      );
    return {
      template: 'lateral',
      accent: isFinanceCompany ? 'marinho' : 'azul',
      reason: isFinanceCompany
        ? 'Sidebar Moderna em Marinho Executivo — visual estruturado em 2 colunas ideal para bancos e áreas administrativas.'
        : 'Sidebar Moderna em Azul Elétrico para equilibrar organização administrativa, competências e clareza visual.',
    };
  }

  if (/(\bpython|\breact|\btypescript|\bsql\b|\baws\b|\bdocker|\bapi\b)/.test(fullNorm)) {
    return {
      template: 'futurista',
      accent: 'azul',
      reason:
        'Tech Futurista recomendado automaticamente pelos termos técnicos identificados na vaga.',
    };
  }

  return {
    template: 'cards',
    accent: 'azul',
    reason:
      'Modular Cards em Azul Elétrico selecionado para apresentar perfil, competências e histórico em blocos fáceis de escanear.',
  };
}
