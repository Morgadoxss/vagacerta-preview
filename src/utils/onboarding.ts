/**
 * Lógica pura do tour de boas-vindas, das ajudas por seção e da busca
 * global — sem JSX, para poder ser testada direto pelo tsx.
 *
 * - O tour aparece 1 vez por conta (chave por conta no localStorage) e
 *   nunca volta depois de dispensado.
 * - A busca é 100% local: uma lista de seções + ações com palavras-chave
 *   e sinônimos; nada vai ao servidor.
 */
import {
  Archive,
  Bell,
  BellRing,
  Briefcase,
  Download,
  FileText,
  Heart,
  HelpCircle,
  Home,
  KeyRound,
  LogOut,
  Mail,
  MailPlus,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  Upload,
  Users,
  Wand2,
  type LucideIcon,
} from 'lucide-react';
import type { AppTab } from '../hooks/useAppState';

// ---------------------------------------------------------------------------
// Tour de boas-vindas (4 passos, no máximo)
// ---------------------------------------------------------------------------

export interface TourStep {
  title: string;
  body: string;
  /** Aba mostrada enquanto o passo está ativo. */
  tab: AppTab;
  icon: LucideIcon;
  /** id do elemento real que o passo destaca com o holofote. */
  targetId: string;
  /** id de reserva quando o alvo principal ainda não existe na tela. */
  fallbackTargetId?: string;
  /** Texto usado quando o passo cai no alvo reserva. */
  fallbackBody?: string;
}

export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Seu currículo base',
    body: 'É aqui que você envia seu currículo: toque em Importar PDF / texto e escolha o PDF. A IA organiza tudo sozinha — é a base de todo o resto.',
    tab: 'curriculo',
    icon: FileText,
    targetId: 'btn-enviar-curriculo',
  },
  {
    title: 'Gerar currículo com IA',
    body: 'É aqui: toque no botão azul Gerar currículo com IA e informe só o cargo. A IA cria a versão sob medida para a vaga — sem você editar nada.',
    tab: 'adaptar',
    icon: Wand2,
    targetId: 'btn-gerar-curriculo-ia',
  },
  {
    title: 'Achar vagas',
    body: 'É aqui que você busca vagas: digite o cargo nesta busca e veja o quanto cada vaga combina com você. Dá para adaptar o currículo em 1 clique.',
    tab: 'vagas',
    icon: Search,
    targetId: 'jobs-query-input',
  },
  {
    title: 'Baixar o PDF pronto',
    body: 'É aqui que você baixa o PDF pronto: toque em Baixar PDF e envie a versão adaptada. Suas candidaturas ficam salvas em Candidaturas.',
    tab: 'adaptar',
    icon: Download,
    targetId: 'btn-baixar-pdf-adaptado',
    fallbackTargetId: 'btn-gerar-curriculo-ia',
    fallbackBody:
      'Você ainda não tem uma versão adaptada — então é aqui que tudo começa: toque em Gerar currículo com IA. Depois que gerar, o botão Baixar PDF aparece neste mesmo lugar.',
  },
];

/**
 * Resolve qual elemento o passo do tour deve destacar: o alvo principal
 * quando ele existe na tela, senão o alvo reserva, senão nenhum.
 * Recebe `exists` como parâmetro para ser testável sem navegador.
 */
export function resolveTourTarget(
  step: TourStep,
  exists: (id: string) => boolean,
): { id: string; fallback: boolean } | null {
  if (exists(step.targetId)) return { id: step.targetId, fallback: false };
  if (step.fallbackTargetId && exists(step.fallbackTargetId)) {
    return { id: step.fallbackTargetId, fallback: true };
  }
  return null;
}

export const TOUR_SEEN_KEY = 'vc-tour-seen-v1';

export function tourSeenKey(storageKey: string): string {
  // Uma chave por conta: trocar de conta nunca herda o "já vi" da outra.
  return `${TOUR_SEEN_KEY}:${storageKey}`;
}

type MiniStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

function defaultStorage(): MiniStorage | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

export function hasSeenTour(
  storageKey: string,
  storage: MiniStorage | undefined = defaultStorage(),
): boolean {
  try {
    return storage?.getItem(tourSeenKey(storageKey)) === '1';
  } catch {
    return false;
  }
}

export function markTourSeen(
  storageKey: string,
  storage: MiniStorage | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(tourSeenKey(storageKey), '1');
  } catch {
    // ignorar indisponibilidade de storage
  }
}

// ---------------------------------------------------------------------------
// Ajuda por seção (botão "?" no topo de cada seção)
// ---------------------------------------------------------------------------

export type HelpSection =
  | 'curriculo'
  | 'vagas'
  | 'adaptar'
  | 'cartas'
  | 'candidaturas'
  | 'alertas';

export const SECTION_HELP: Record<HelpSection, { title: string; body: string }> = {
  curriculo: {
    title: 'Currículo',
    body: 'Aqui fica seu currículo base, com experiências, formação e habilidades. Envie o PDF ou cole o texto e a IA organiza tudo sozinha. A ação principal é Importar PDF / texto e depois Analisar currículo para ver sua nota.',
  },
  vagas: {
    title: 'Vagas',
    body: 'Busque vagas reais em tempo real e veja o quanto combinam com seu currículo. Toque no coração para salvar uma vaga e em Adaptar para gerar uma versão sob medida. As vagas salvas ficam na aba Salvas.',
  },
  adaptar: {
    title: 'Adaptar',
    body: 'Informe o cargo e a empresa e toque em Gerar currículo com IA — a versão sob medida sai sozinha, sem edição manual. Depois baixe o PDF pronto ou crie uma carta para a mesma vaga.',
  },
  cartas: {
    title: 'Cartas',
    body: 'Crie cartas de apresentação sob medida para cada vaga, com o tom que você escolher. Vincule a uma vaga já adaptada ou preencha o cargo manualmente. Depois copie o texto ou baixe em PDF.',
  },
  candidaturas: {
    title: 'Candidaturas',
    body: 'Acompanhe todas as vagas para as quais você se candidatou, com etapa, data de retorno e anotações. Toque em Nova candidatura para registrar uma, ou salve direto de uma vaga adaptada.',
  },
  alertas: {
    title: 'Alertas',
    body: 'Crie um alerta com cargo, cidade e salário mínimo para receber um e-mail quando surgir uma vaga com seu perfil. Toque em Verificar alertas agora para procurar na hora.',
  },
};

// ---------------------------------------------------------------------------
// Busca global (Ctrl+K): seções + ações, tudo local
// ---------------------------------------------------------------------------

export interface SearchItem {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Palavras-chave e sinônimos (sem acento importa: a busca normaliza). */
  keywords: string[];
  run: () => void;
}

export interface SearchDeps {
  isAdmin: boolean;
  onNavigate: (tab: AppTab) => void;
  onOpenImport: (mode?: 'pdf' | 'paste') => void;
  onOpenAiConfig: () => void;
  onToggleTheme: () => void;
  onExportBackup: () => void;
  onSignOut: () => void;
  onReplayTour: () => void;
  onFocusAfterNavigate: (tab: AppTab, elementId: string) => void;
}

export function buildSearchItems(deps: SearchDeps): SearchItem[] {
  const items: SearchItem[] = [
    {
      id: 'inicio',
      label: 'Início',
      description: 'Painel com sua nota, atalhos e vagas para você',
      icon: Home,
      keywords: ['inicio', 'home', 'painel', 'comeco', 'dashboard', 'principal'],
      run: () => deps.onNavigate('inicio'),
    },
    {
      id: 'curriculo',
      label: 'Currículo',
      description: 'Seu currículo base: enviar, editar e analisar',
      icon: FileText,
      keywords: ['curriculo', 'cv', 'resume', 'experiencia', 'formacao', 'habilidades', 'base'],
      run: () => deps.onNavigate('curriculo'),
    },
    {
      id: 'vagas',
      label: 'Vagas',
      description: 'Buscar vagas reais e ver o match com seu currículo',
      icon: Search,
      keywords: ['vaga', 'vagas', 'emprego', 'trabalho', 'buscar', 'oportunidade', 'estagio'],
      run: () => deps.onNavigate('vagas'),
    },
    {
      id: 'adaptar',
      label: 'Adaptar',
      description: 'Gerar uma versão do currículo sob medida para cada vaga',
      icon: Wand2,
      keywords: ['adaptar', 'gerar', 'ia', 'gemini', 'versao', 'personalizar', 'sob medida'],
      run: () => deps.onNavigate('adaptar'),
    },
    {
      id: 'cartas',
      label: 'Cartas',
      description: 'Cartas de apresentação para cada vaga',
      icon: Mail,
      keywords: ['carta', 'cartas', 'apresentacao', 'mensagem', 'email', 'cover letter'],
      run: () => deps.onNavigate('cartas'),
    },
    {
      id: 'candidaturas',
      label: 'Candidaturas',
      description: 'Acompanhar suas candidaturas e entrevistas',
      icon: Briefcase,
      keywords: ['candidatura', 'candidaturas', 'entrevista', 'processo', 'acompanhamento', 'inscricao'],
      run: () => deps.onNavigate('candidaturas'),
    },
    {
      id: 'alertas',
      label: 'Alertas',
      description: 'Receber e-mail quando surgir uma vaga com seu perfil',
      icon: Bell,
      keywords: ['alerta', 'alertas', 'aviso', 'notificacao', 'email', 'nova vaga'],
      run: () => deps.onNavigate('alertas'),
    },
    {
      id: 'gerar-ia',
      label: 'Gerar currículo com IA',
      description: 'Criar a versão adaptada para uma vaga, automaticamente',
      icon: Wand2,
      keywords: ['gerar', 'ia', 'gemini', 'criar', 'automatico', 'adaptado', 'versao'],
      run: () => deps.onNavigate('adaptar'),
    },
    {
      id: 'enviar-curriculo',
      label: 'Enviar currículo',
      description: 'Importar seu PDF ou colar o texto do currículo',
      icon: Upload,
      keywords: ['enviar', 'importar', 'pdf', 'subir', 'anexar', 'documento', 'arquivo'],
      run: () => {
        deps.onNavigate('curriculo');
        deps.onOpenImport('pdf');
      },
    },
    {
      id: 'analisar-curriculo',
      label: 'Analisar currículo',
      description: 'Ver sua nota ATS e o que melhorar no currículo',
      icon: Sparkles,
      keywords: ['analisar', 'analise', 'nota', 'ats', 'pontuacao', 'avaliar'],
      run: () => deps.onFocusAfterNavigate('curriculo', 'btn-analisar-curriculo'),
    },
    {
      id: 'baixar-pdf-adaptado',
      label: 'Baixar PDF do currículo adaptado',
      description: 'Baixar a versão sob medida para a vaga, pronta para enviar',
      icon: Download,
      keywords: ['baixar', 'pdf', 'download', 'exportar', 'imprimir', 'adaptado'],
      run: () => deps.onFocusAfterNavigate('adaptar', 'btn-baixar-pdf-adaptado'),
    },
    {
      id: 'baixar-pdf-base',
      label: 'Baixar PDF do currículo base',
      description: 'Baixar seu currículo base em PDF',
      icon: Download,
      keywords: ['baixar', 'pdf', 'download', 'exportar', 'imprimir', 'base'],
      run: () => deps.onFocusAfterNavigate('curriculo', 'btn-baixar-pdf-base'),
    },
    {
      id: 'nova-carta',
      label: 'Nova carta',
      description: 'Escrever uma carta de apresentação para uma vaga',
      icon: MailPlus,
      keywords: ['nova carta', 'criar carta', 'escrever', 'carta', 'apresentacao'],
      run: () => deps.onNavigate('cartas'),
    },
    {
      id: 'nova-candidatura',
      label: 'Nova candidatura',
      description: 'Registrar uma vaga para acompanhar o processo',
      icon: Plus,
      keywords: ['nova candidatura', 'registrar', 'adicionar', 'candidatura'],
      run: () => deps.onNavigate('candidaturas'),
    },
    {
      id: 'criar-alerta',
      label: 'Criar alerta',
      description: 'Criar um alerta de vaga por cargo, cidade e salário',
      icon: BellRing,
      keywords: ['criar alerta', 'novo alerta', 'aviso', 'notificacao', 'monitorar'],
      run: () => deps.onFocusAfterNavigate('alertas', 'alert-query'),
    },
    {
      id: 'verificar-alertas',
      label: 'Verificar alertas agora',
      description: 'Procurar vagas novas para os seus alertas na hora',
      icon: RefreshCw,
      keywords: ['verificar', 'checar', 'buscar alertas', 'procurar', 'alerta'],
      run: () => deps.onNavigate('alertas'),
    },
    {
      id: 'vagas-salvas',
      label: 'Ver vagas salvas',
      description: 'Suas vagas favoritadas, com o coração',
      icon: Heart,
      keywords: ['salvas', 'favoritas', 'salvei', 'guardadas', 'coracao', 'favorito'],
      run: () => deps.onNavigate('vagas'),
    },
    {
      id: 'configurar-ia',
      label: 'Configurar IA (chave Gemini)',
      description: 'Conectar sua chave do Google Gemini ou usar o Modo Local',
      icon: KeyRound,
      keywords: ['ia', 'gemini', 'chave', 'api', 'configurar', 'modelo', 'motor', 'configuracao'],
      run: () => deps.onOpenAiConfig(),
    },
    {
      id: 'trocar-tema',
      label: 'Trocar tema (claro / escuro)',
      description: 'Alternar entre modo claro e modo escuro',
      icon: Sun,
      keywords: ['tema', 'claro', 'escuro', 'dark', 'light', 'modo', 'aparencia'],
      run: () => deps.onToggleTheme(),
    },
    {
      id: 'exportar-backup',
      label: 'Exportar backup JSON',
      description: 'Baixar uma cópia de todos os seus dados',
      icon: Archive,
      keywords: ['backup', 'exportar', 'json', 'baixar dados', 'copia', 'salvar dados'],
      run: () => deps.onExportBackup(),
    },
    {
      id: 'refazer-tour',
      label: 'Ver tour de boas-vindas novamente',
      description: 'Rever o passo a passo de como usar o site',
      icon: HelpCircle,
      keywords: ['tour', 'ajuda', 'tutorial', 'como usar', 'boas-vindas', 'guia', 'passo a passo'],
      run: () => deps.onReplayTour(),
    },
    {
      id: 'sair',
      label: 'Sair da conta',
      description: 'Encerrar sua sessão neste navegador',
      icon: LogOut,
      keywords: ['sair', 'logout', 'encerrar', 'conta', 'deslogar'],
      run: () => deps.onSignOut(),
    },
  ];

  if (deps.isAdmin) {
    items.push({
      id: 'usuarios',
      label: 'Usuários',
      description: 'Ver quem usa o site (só o dono)',
      icon: Users,
      keywords: ['usuario', 'usuarios', 'admin', 'dono', 'contas', 'pessoas'],
      run: () => deps.onNavigate('usuarios'),
    });
  }

  return items;
}

/** Normaliza para busca: minúsculas e sem acento ("currículo" = "curriculo"). */
export function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Filtra as opções da busca: todas as palavras digitadas precisam
 * aparecer no rótulo, na descrição ou nas palavras-chave do item.
 */
export function filterSearchItems(items: SearchItem[], query: string): SearchItem[] {
  const words = normalizeSearchText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((item) => {
    const haystack = normalizeSearchText(
      `${item.label} ${item.description} ${item.keywords.join(' ')}`,
    );
    return words.every((word) => haystack.includes(word));
  });
}
