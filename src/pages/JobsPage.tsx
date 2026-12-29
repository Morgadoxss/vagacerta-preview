import { CSSProperties, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  BookmarkPlus,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Heart,
  Loader2,
  Mail,
  MapPin,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import {
  AiSettings,
  DisabilityTypeId,
  ExternalJob,
  JobAlert,
  JobSearchResponse,
  JobSource,
  JobSourceStatus,
  ResumeDocument,
  SavedJob,
} from '@shared/types';
import {
  detectNewJobs,
  displayLocation,
  findCityCoord,
  findNearestCity,
  formatJobDate,
  formatUpdatedAgo,
  isGenericLocation,
  isJobOlderThanMonths,
  isSpecificLocation,
  jobDistanceKm,
  jobIdentityKey,
  jobMatchesAlert,
  locationMatchesForJob,
  publishedAtMs,
} from '@shared/jobFilters';
import {
  clearSearchHistory,
  hasSearchHistory,
  loadSearchHistory,
  personalBoostForJob,
  recordJobInterest,
  recordSearch,
  topInterestTerms,
  type SearchHistory,
} from '../utils/searchHistory';
import {
  DISABILITY_TYPES,
  disabilityTypeLabel,
  jobMatchesDisabilityType,
  needsPcdResearch,
  withPcdSearchTerm,
} from '@shared/pcdUtils';
import { SearchSequenceGate } from '@shared/searchRace';
import { SectionHelpButton } from '../components/ui/HelpModal';
import { searchExternalJobs } from '../services/api';
import { isStaticHost } from '../services/auth';

interface JobsPageProps {
  resume: ResumeDocument;
  hasResumeContent: boolean;
  aiSettings: AiSettings;
  /** Chave automática do servidor (GEMINI_API_KEY): Indeed & CIEE já entram sem chave pessoal. */
  envKeyConfigured: boolean;
  savedJobs: SavedJob[];
  /** Alertas ativos da conta — o auto-refresh avisa quando chega vaga que casa com um deles. */
  alerts: JobAlert[];
  /** Chave por conta (`user:<id>` ou `local`) — o aprendizado de busca fica só nela. */
  storageKey: string;
  onAdaptFromExternalJob: (job: ExternalJob) => Promise<void>;
  onSaveJobToApplications: (job: ExternalJob) => void;
  onToggleSaveJob: (job: ExternalJob) => void;
  onOpenEmailApply: (job: ExternalJob) => void;
  onOpenAiConfig: () => void;
  onOpenImport: () => void;
  onUseSampleProfile: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const SOURCE_BADGE_STYLES: Record<JobSource, string> = {
  gupy: 'bg-accent-soft text-accent-strong',
  linkedin: 'bg-info-soft text-info',
  remotar: 'bg-cyan-soft text-accent-strong',
  remotive: 'bg-success-soft text-success-strong',
  indeed: 'bg-warn-soft text-warn',
  ciee: 'bg-success-soft text-success-strong',
  infojobs: 'bg-warn-soft text-warn',
  catho: 'bg-info-soft text-info',
  vagascom: 'bg-success-soft text-success-strong',
  empregoscom: 'bg-cyan-soft text-accent-strong',
  web: 'bg-neutral-soft text-neutral',
};

const MAX_PROXIMITY_KM = 150;

/** Vagas por fonte na busca normal; "Carregar mais vagas" pede o máximo. */
const DEFAULT_RESULT_LIMIT = 40;
const MAX_RESULT_LIMIT = 100;

/**
 * Termo efetivo da busca: com o filtro "Jovem Aprendiz" ligado, o termo
 * "jovem aprendiz" vai junto na busca às fontes. Só filtrar a lista não
 * basta, porque quase nenhuma fonte informa o tipo de contrato (no feed
 * geral, de 238 vagas só 2 vinham marcadas como aprendiz); com o termo
 * na busca, voltam ~150 vagas de aprendiz de verdade.
 */
function withContractTerm(term: string, filter: ContractFilter): string {
  if (filter !== 'Jovem Aprendiz') return term;
  const t = term.trim();
  if (/aprendiz/i.test(t)) return t;
  return t ? `${t} jovem aprendiz` : 'jovem aprendiz';
}

type PcdFilter = 'todos' | 'pcd' | 'nao-pcd';
type ContractFilter = '' | 'Estágio' | 'Jovem Aprendiz' | 'CLT';
type ShiftFilter = '' | 'Diurno' | 'Matutino' | 'Vespertino' | 'Noturno';

function FilterChip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
        active
          ? 'border-accent bg-accent-soft text-accent-strong'
          : 'border-line bg-card text-muted hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

/**
 * Opções do tipo de deficiência, exibidas ao selecionar o filtro
 * PCD (pedido do Guilherme, 2026-12-15). Escolher um tipo mantém as
 * vagas PCD que citam esse tipo e as que não especificam tipo; vaga
 * que especifica outro tipo sai da lista. "Outra" abre texto livre.
 */
function PcdTypeOptions({
  value,
  other,
  onChange,
  onOtherChange,
}: {
  value: DisabilityTypeId | '';
  other: string;
  onChange: (value: DisabilityTypeId | '') => void;
  onOtherChange: (value: string) => void;
}) {
  return (
    <div className="mt-2">
      <span className="mb-1.5 block text-xs font-medium text-muted">
        Tipo de deficiência:
      </span>
      <div
        className="flex flex-wrap gap-1.5"
        role="group"
        aria-label="Tipo de deficiência"
      >
        {DISABILITY_TYPES.map((option) => (
          <FilterChip
            key={option.id}
            active={value === option.id}
            onClick={() => onChange(value === option.id ? '' : option.id)}
          >
            {option.label}
          </FilterChip>
        ))}
      </div>
      {value === 'outra' && (
        <input
          type="text"
          value={other}
          maxLength={80}
          onChange={(e) => onOtherChange(e.target.value)}
          placeholder="Descreva sua deficiência"
          aria-label="Descreva sua deficiência"
          className="field-input mt-2 max-w-sm"
        />
      )}
      <p className="mt-1.5 text-[11px] text-muted">
        Vagas PCD que não especificam o tipo continuam aparecendo.
      </p>
    </div>
  );
}

export function JobsPage({
  resume,
  hasResumeContent,
  aiSettings,
  envKeyConfigured,
  savedJobs,
  alerts,
  storageKey,
  onAdaptFromExternalJob,
  onSaveJobToApplications,
  onToggleSaveJob,
  onOpenEmailApply,
  onOpenAiConfig,
  onOpenImport,
  onUseSampleProfile,
  onNotify,
}: JobsPageProps) {
  // Os campos de busca começam vazios: nada pré-preenchido do currículo.
  // Só aparece o placeholder (texto de fundo, que some ao digitar) —
  // a pessoa nunca precisa apagar nada. As sugestões ficam nos botões
  // abaixo do formulário ("Do seu perfil:").
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [workModeFilter, setWorkModeFilter] = useState<ExternalJob['workMode']>('');
  const [sourceFilter, setSourceFilter] = useState<'todas' | JobSource>('todas');
  const [proximityKm, setProximityKm] = useState(MAX_PROXIMITY_KM);
  const [geoStatus, setGeoStatus] = useState<
    'idle' | 'locating' | 'done' | 'denied' | 'unsupported' | 'far' | 'error'
  >('idle');
  const [geoCity, setGeoCity] = useState('');
  const [geoMessage, setGeoMessage] = useState('');
  const [pcdFilter, setPcdFilter] = useState<PcdFilter>('todos');
  // Tipo de deficiência do filtro PCD. Começa com o tipo que a
  // própria pessoa marcou no currículo (se marcou), mas só vale
  // quando ela seleciona o filtro PCD — e pode trocar/limpar aqui
  // sem mexer no currículo.
  const [pcdDisabilityType, setPcdDisabilityType] = useState<
    DisabilityTypeId | ''
  >(
    resume.contact.isPcd === true
      ? resume.contact.disabilityType || ''
      : '',
  );
  const [pcdDisabilityOther, setPcdDisabilityOther] = useState(
    resume.contact.isPcd === true
      ? resume.contact.disabilityOther || ''
      : '',
  );
  const [contractFilter, setContractFilter] = useState<ContractFilter>('');
  const [shiftFilter, setShiftFilter] = useState<ShiftFilter>('');
  const [searching, setSearching] = useState(false);
  const [adaptingJobId, setAdaptingJobId] = useState<string | null>(null);
  const [result, setResult] = useState<JobSearchResponse | null>(null);
  const [savedOnly, setSavedOnly] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  /** Limite de vagas por fonte da busca atual (40; 100 após "Carregar mais"). */
  const [resultLimit, setResultLimit] = useState(DEFAULT_RESULT_LIMIT);

  // --- Aprendizado por conta (feed vazio personalizado) ---
  // Histórico de buscas e cliques desta conta, só no navegador dela.
  // Termos buscados com frequência empurram vagas parecidas para cima no
  // feed vazio — qualquer termo, nunca um termo fixo no código.
  const [searchHistory, setSearchHistory] = useState<SearchHistory>(() =>
    loadSearchHistory(storageKey),
  );
  // Navegar ao abrir a aba (1 vez por montagem): busca vazia = mais
  // recentes de todas as áreas, sem precisar digitar nada.
  const autoBrowsedRef = useRef(false);
  // Sequência das buscas: só a resposta da busca mais recente vale.
  // Sem isso, a busca inicial automática (feed geral) podia chegar
  // DEPOIS da busca PCD e sobrescrever a lista — a tela ficava com o
  // feed geral filtrado pelo chip PCD: só ~2 vagas (2026-12-15).
  // E a atualização automática nunca rouba a vez de uma busca manual
  // em andamento — era isso que deixava o "carregando" ligado para
  // sempre ao buscar com filtro (2026-12-15). Ver shared/searchRace.
  const searchGateRef = useRef(new SearchSequenceGate());
  const pcdHealRef = useRef('');

  // --- Atualização automática da lista (a cada 60 s, em segundo plano) ---
  const AUTO_REFRESH_MS = 60_000;
  const TYPING_PAUSE_MS = 3_000;
  // Ids das vagas que chegaram na última atualização (destaque "Nova").
  const [newJobIds, setNewJobIds] = useState<Set<string>>(new Set());
  // Ids das vagas novas que casam com um alerta ativo (selo "Alerta").
  const [alertJobIds, setAlertJobIds] = useState<Set<string>>(new Set());
  // Chaves de vagas já avisadas como "alerta" nesta sessão — cada vaga
  // só dispara o aviso uma vez.
  const alertNotifiedKeysRef = useRef<Set<string>>(new Set());
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Relógio do "Atualizado há..." — só re-renderiza de 15 em 15 s.
  const [nowTick, setNowTick] = useState(() => Date.now());
  // Chaves estáveis das vagas do último resultado (para detectar as novas).
  const seenKeysRef = useRef<Set<string> | null>(null);
  const refreshingRef = useRef(false);
  const lastTypingRef = useRef(0);
  // Valores "vivos" da busca, para o intervalo não ficar com valores velhos.
  const liveRef = useRef({
    query,
    location,
    contractFilter,
    pcdFilter,
    resultLimit,
    aiSettings,
    hasResumeContent,
    resumeContent: resume.content,
    alerts,
    onNotify,
  });
  liveRef.current = {
    query,
    location,
    contractFilter,
    pcdFilter,
    resultLimit,
    aiSettings,
    hasResumeContent,
    resumeContent: resume.content,
    alerts,
    onNotify,
  };

  const savedIds = useMemo(
    () => new Set(savedJobs.map((s) => s.job.id)),
    [savedJobs],
  );
  const isSaved = (jobId: string) => savedIds.has(jobId);

  const quickQueries = useMemo(() => {
    const items: string[] = [];
    if (resume.content.experiences[0]?.role) {
      items.push(resume.content.experiences[0].role);
    }
    for (const skill of resume.content.skills.slice(0, 3)) {
      if (!items.includes(skill)) items.push(skill);
    }
    if (items.length === 0) {
      return ['Desenvolvedor', 'Analista Administrativo', 'Produto', 'Estágio'];
    }
    return items.slice(0, 4);
  }, [resume]);

  const executeSearch = async (
    searchTerm: string,
    searchLoc: string,
    limitOverride?: number,
    contractOverride?: ContractFilter,
    pcdOverride?: PcdFilter,
  ) => {
    const typedTerm = searchTerm.trim();
    // Só 1 caractere é recusado; vazio = navegar (mais recentes de tudo).
    if (typedTerm.length === 1) {
      onNotify('error', 'Digite um cargo ou área com pelo menos 2 letras.');
      return;
    }
    // Com "Jovem Aprendiz" ligado, o termo vai junto na busca às fontes.
    // Com o filtro PCD ligado, idem: buscar "PCD" nas fontes traz
    // centenas de vagas PCD reais; só filtrar a lista genérica trazia
    // quase nenhuma (reclamação do Guilherme, 2026-12-15).
    const cleanTerm = withPcdSearchTerm(
      withContractTerm(typedTerm, contractOverride ?? contractFilter),
      (pcdOverride ?? pcdFilter) === 'pcd',
    );
    // Aprende com a busca real desta conta (nunca com termo inventado).
    if (cleanTerm.length >= 2) {
      setSearchHistory(recordSearch(storageKey, cleanTerm));
    }

    const seq = searchGateRef.current.beginManual();
    setSearching(true);
    try {
      const data = await searchExternalJobs(
        {
          query: cleanTerm,
          location: searchLoc.trim() || 'Brasil',
          resumeContent: hasResumeContent ? resume.content : undefined,
          limit: limitOverride ?? resultLimit,
        },
        aiSettings,
      );
      if (!searchGateRef.current.isCurrent(seq)) return; // resposta antiga: ignora
      setResult(data);
      // A busca manual vira a base: nada é "novo" agora, e o relógio zera.
      seenKeysRef.current = new Set(data.jobs.map(jobIdentityKey));
      setNewJobIds(new Set());
      setLastUpdatedAt(Date.now());
      setRefreshError(false);
      setSourceFilter('todas');
      onNotify(
        data.jobs.length > 0 ? 'success' : 'info',
        data.jobs.length > 0
          ? cleanTerm
            ? `${data.jobs.length} vagas reais encontradas para "${cleanTerm}".`
            : `${data.jobs.length} vagas recentes de todas as áreas.`
          : 'Nenhuma vaga retornada diretamente; experimente outro termo ou abra os atalhos abaixo.',
      );
    } catch (err) {
      if (!searchGateRef.current.isCurrent(seq)) return;
      // A lista anterior continua na tela: só avisa o que houve.
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Erro ao buscar vagas externas.',
      );
    } finally {
      // O "carregando" SEMPRE desliga quando a busca manual mais
      // recente termina — sucesso, erro ou resposta descartada.
      if (searchGateRef.current.finishManual(seq)) setSearching(false);
    }
  };

  // Ao abrir a aba, navega sozinho (busca vazia = mais recentes de tudo).
  useEffect(() => {
    if (autoBrowsedRef.current) return;
    autoBrowsedRef.current = true;
    void executeSearch('', '');
    // Só na montagem — a busca manual usa executeSearch diretamente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-correção: filtro PCD ligado, mas a lista na tela ainda é o
  // feed geral (busca antiga que venceu a corrida, aba aberta desde
  // antes de uma publicação, etc.) — refaz a busca PCD sozinho em vez
  // de mostrar só as ~2 vagas PCD do feed geral.
  useEffect(() => {
    if (!result || searching) return;
    if (!needsPcdResearch(pcdFilter === 'pcd', result.query)) return;
    const healKey = `${result.searchedAt}|${query}|${location}`;
    if (pcdHealRef.current === healKey) return;
    pcdHealRef.current = healKey;
    void executeSearch(query, location, undefined, undefined, 'pcd');
    // executeSearch usa os valores atuais de query/location.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, searching, pcdFilter]);

  /**
   * Renovação silenciosa da busca atual, em segundo plano.
   * Não mostra o esqueleto nem limpa a lista: se falhar, a lista antiga
   * continua na tela e a próxima tentativa acontece no ciclo seguinte.
   */
  const refreshJobs = useCallback(async () => {
    if (refreshingRef.current) return; // ciclo anterior ainda rodando
    if (typeof document !== 'undefined' && document.hidden) return;
    if (Date.now() - lastTypingRef.current < TYPING_PAUSE_MS) return; // digitando
    const {
      query: q,
      location: loc,
      contractFilter: liveContract,
      pcdFilter: livePcd,
      resultLimit: liveLimit,
      aiSettings: settings,
      hasResumeContent: hasResume,
      resumeContent,
      alerts: liveAlerts,
      onNotify: notify,
    } = liveRef.current;
    const typedTerm = q.trim();
    // A busca com "Jovem Aprendiz"/PCD ligados leva os termos junto,
    // senão a atualização automática voltaria o feed geral a cada 60 s.
    const cleanTerm = withPcdSearchTerm(
      withContractTerm(typedTerm, liveContract),
      livePcd === 'pcd',
    );
    // Busca vazia também renova (feed de mais recentes); só 1 letra não.
    if (typedTerm.length === 1) return;
    // Nunca durante uma busca manual: roubar a sequência dela fazia a
    // resposta ser descartada e o "carregando" ficar ligado para
    // sempre. Espera o próximo ciclo (60 s ou voltar para a aba).
    const seq = searchGateRef.current.beginRefresh();
    if (seq === null) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      const data = await searchExternalJobs(
        {
          query: cleanTerm,
          location: loc.trim() || 'Brasil',
          resumeContent: hasResume ? resumeContent : undefined,
          limit: liveLimit,
        },
        settings,
      );
      if (!searchGateRef.current.isCurrent(seq)) return; // busca mais nova venceu
      const fresh = detectNewJobs(seenKeysRef.current, data.jobs);
      seenKeysRef.current = new Set(data.jobs.map(jobIdentityKey));
      setResult(data);
      setLastUpdatedAt(Date.now());
      setRefreshError(false);
      if (fresh.length > 0) {
        setNewJobIds(new Set(fresh.map((job) => job.id)));
        notify(
          'success',
          fresh.length === 1
            ? '1 vaga nova acabou de chegar.'
            : `${fresh.length} vagas novas acabaram de chegar.`,
        );
        // Vagas novas que casam com um alerta ativo: aviso na hora, mesmo
        // antes do e-mail — cada vaga só avisa uma vez por sessão.
        const alertMatches = fresh.filter((job) =>
          liveAlerts.some((a) => a.active && jobMatchesAlert(job, a)),
        );
        const newAlertMatches = alertMatches.filter(
          (job) => !alertNotifiedKeysRef.current.has(jobIdentityKey(job)),
        );
        if (newAlertMatches.length > 0) {
          for (const job of newAlertMatches) {
            alertNotifiedKeysRef.current.add(jobIdentityKey(job));
          }
          setAlertJobIds(
            (prev) => new Set([...prev, ...newAlertMatches.map((j) => j.id)]),
          );
          const first = newAlertMatches[0];
          const matchedAlert = liveAlerts.find(
            (a) => a.active && jobMatchesAlert(first, a),
          );
          notify(
            'success',
            `Nova vaga para o seu alerta "${matchedAlert?.query ?? ''}": ${first.title} — ${first.company}.`,
          );
        }
      } else {
        setNewJobIds(new Set());
      }
    } catch {
      // Mantém a lista antiga; só avisa que não deu para atualizar agora.
      setRefreshError(true);
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }, []);

  // Liga o intervalo só quando há um resultado na tela (nunca na aba Salvas).
  // Ao sair da aba Vagas o componente desmonta (key={activeTab} no App) e o
  // intervalo morre junto — não há busca rodando em outra aba.
  useEffect(() => {
    if (!result || savedOnly) return;
    const id = window.setInterval(() => {
      void refreshJobs();
    }, AUTO_REFRESH_MS);
    // Aba escondida pausa o intervalo; ao voltar, renova na hora.
    const onVisibility = () => {
      if (!document.hidden) void refreshJobs();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [result, savedOnly, refreshJobs]);

  // Relógio do "Atualizado há..." — só re-renderiza de 15 em 15 s.
  useEffect(() => {
    if (!result) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [result]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void executeSearch(query, location);
  };

  /** "Carregar mais vagas": refaz a mesma busca pedindo o máximo por
   *  fonte (100). A atualização automática continua com esse limite,
   *  então a lista não encolhe de volta sozinha. */
  const handleLoadMore = () => {
    setResultLimit(MAX_RESULT_LIMIT);
    void executeSearch(query, location, MAX_RESULT_LIMIT);
  };

  /**
   * Geolocalização só quando a pessoa toca no botão — nunca automática ao
   * abrir a página. A coordenada fica só no navegador (não é enviada a
   * nenhum servidor): só a cidade mais próxima vira base da busca.
   */
  const handleUseMyLocation = () => {
    if (!('geolocation' in navigator)) {
      setGeoStatus('unsupported');
      setGeoMessage(
        'Seu navegador não tem geolocalização — continue com a cidade digitada.',
      );
      return;
    }
    setGeoStatus('locating');
    setGeoMessage('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nearest = findNearestCity(
          pos.coords.latitude,
          pos.coords.longitude,
        );
        if (!nearest) {
          setGeoStatus('error');
          setGeoMessage(
            'Não encontramos uma cidade conhecida perto de você — continue com a cidade digitada.',
          );
          return;
        }
        const label = `${nearest.city.name}, ${nearest.city.uf}`;
        if (nearest.distanceKm > MAX_PROXIMITY_KM) {
          setGeoStatus('far');
          setGeoCity(label);
          setGeoMessage(
            `A cidade mais próxima é ${label}, a ≈ ${nearest.distanceKm} km de você (mais de ${MAX_PROXIMITY_KM} km) — mantivemos a cidade digitada como base.`,
          );
          return;
        }
        setGeoCity(label);
        setGeoStatus('done');
        setLocation(label);
        setGeoMessage(
          `Você está em ${label} (aprox.) — a Localidade e a proximidade já usam essa cidade.`,
        );
        onNotify('success', `Localização detectada: ${label} (aprox.).`);
      },
      () => {
        setGeoStatus('denied');
        setGeoMessage(
          'Não conseguimos acessar sua localização — continue com a cidade digitada.',
        );
      },
      { timeout: 10000, maximumAge: 60000 },
    );
  };

  const handleAdaptClick = async (job: ExternalJob) => {
    setAdaptingJobId(job.id);
    setSearchHistory(recordJobInterest(storageKey, job));
    try {
      await onAdaptFromExternalJob(job);
    } finally {
      setAdaptingJobId(null);
    }
  };

  /** Registra o clique numa vaga (abrir ou salvar) como sinal de interesse. */
  const handleJobInterest = (job: ExternalJob) => {
    setSearchHistory(recordJobInterest(storageKey, job));
  };

  /** Cidade de referência da distância: a digitada no campo Localidade, ou
   *  a cidade do currículo quando nada foi digitado. Sem uma cidade-base
   *  com coordenada conhecida o filtro de proximidade não tem como
   *  funcionar: toda distância fica desconhecida e passava pelo filtro
   *  (foi assim que uma vaga da Bahia apareceu num filtro de 20 km). */
  const profileCity = (resume.contact?.location || '').trim();
  const baseLocation = location.trim() || profileCity;
  const baseCoord = useMemo(() => findCityCoord(baseLocation), [baseLocation]);
  const hasProximityBase = Boolean(baseCoord);
  const proximityActive = proximityKm < MAX_PROXIMITY_KM;

  /** Vagas com a distância aproximada até a cidade de referência (quando calculável). */
  const jobsWithDistance = useMemo(() => {
    if (!result) return [];
    return result.jobs.map((job) => {
      if (job.workMode === 'Remoto') return { ...job, distanceKm: undefined };
      const km = jobDistanceKm(job.location, baseLocation);
      return { ...job, distanceKm: km ?? undefined };
    });
  }, [result, baseLocation]);

  const hasActiveQuickFilters =
    pcdFilter !== 'todos' ||
    contractFilter !== '' ||
    shiftFilter !== '' ||
    workModeFilter !== '' ||
    proximityKm < MAX_PROXIMITY_KM;

  const clearQuickFilters = () => {
    const wasApprentice = contractFilter === 'Jovem Aprendiz';
    const wasPcd = pcdFilter === 'pcd';
    setPcdFilter('todos');
    setPcdDisabilityType('');
    setPcdDisabilityOther('');
    setContractFilter('');
    setShiftFilter('');
    setWorkModeFilter('');
    setProximityKm(MAX_PROXIMITY_KM);
    // Saindo de "Jovem Aprendiz"/PCD, volta o feed geral (a busca
    // estava com os termos junto).
    if (wasApprentice || wasPcd) {
      void executeSearch(query, location, undefined, '', 'todos');
    }
  };

  /**
   * Troca o filtro de contrato (chips rápidos e cartão de Filtros).
   * Ligar ou desligar "Jovem Aprendiz" refaz a busca, porque o termo
   * "jovem aprendiz" vai junto na busca às fontes; os outros filtros
   * só refiltram a lista que já está na tela.
   */
  /**
   * Troca o filtro PCD (chip rápido e cartão de Filtros). Entrar ou
   * sair do PCD refaz a busca, porque o termo "PCD" vai junto na
   * busca às fontes — só filtrar a lista genérica trazia quase
   * nenhuma vaga PCD. "Não PCD" só refiltra a lista atual.
   */
  const handlePcdFilter = (value: PcdFilter) => {
    const touchesPcd = pcdFilter === 'pcd' || value === 'pcd';
    setPcdFilter(value);
    if (touchesPcd && value !== pcdFilter) {
      void executeSearch(query, location, undefined, undefined, value);
    }
  };

  const handleContractFilter = (value: ContractFilter) => {
    const next: ContractFilter = contractFilter === value ? '' : value;
    const touchesApprentice =
      contractFilter === 'Jovem Aprendiz' || next === 'Jovem Aprendiz';
    setContractFilter(next);
    if (touchesApprentice) {
      void executeSearch(query, location, undefined, next);
    }
  };

  const visibleJobs = useMemo(() => {
    const filtered = jobsWithDistance.filter((job) => {
      const matchSource =
        sourceFilter === 'todas'
          ? true
          : sourceFilter === 'indeed'
            ? job.source === 'indeed' || job.source === 'ciee'
            : job.source === sourceFilter;
      const matchMode =
        !workModeFilter ||
        !job.workMode ||
        job.workMode === workModeFilter;
      // A localidade digitada filtra aqui também, em tempo real, sem nova busca.
      // Presencial/híbrida de outra cidade sai; remota fica, mas é sinalizada
      // como remota no card (não como se fosse da cidade).
      const matchLocation = locationMatchesForJob(
        job.location,
        job.workMode,
        location,
      );
      // Proximidade: vagas remotas não entram no limite. Com o limite ativo
      // e uma cidade-base conhecida, só entram vagas com distância conhecida
      // dentro do limite — vaga sem cidade calculável não passa como se
      // fosse perto (era assim que uma vaga da Bahia passava num filtro de
      // 20 km). Sem cidade-base o limite não tem como ser aplicado.
      const matchProximity =
        job.workMode === 'Remoto' ||
        !proximityActive ||
        !hasProximityBase ||
        (job.distanceKm !== undefined && job.distanceKm <= proximityKm);
      const matchPcd =
        pcdFilter === 'todos'
          ? true
          : pcdFilter === 'pcd'
            ? job.isPcd === true &&
              jobMatchesDisabilityType(
                `${job.title} ${job.description || ''}`,
                pcdDisabilityType,
                pcdDisabilityOther,
              )
            : job.isPcd !== true;
      // Modalidade, contrato e turno só escondem a vaga quando ela diz o
      // contrário do filtro; vagas sem essa informação continuam na lista,
      // porque a maioria das fontes não informa esses dados. (PCD continua
      // estrito: só entram vagas marcadas como PCD.)
      // Exceção: "Jovem Aprendiz" é estrito — o termo já vai na busca às
      // fontes, então a lista é de vagas de aprendiz; mostrar vaga sem
      // essa marca seria mostrar vaga que não é de aprendiz.
      const matchContract =
        !contractFilter ||
        (contractFilter === 'Jovem Aprendiz'
          ? job.contractType === 'Jovem Aprendiz'
          : !job.contractType || job.contractType === contractFilter);
      const matchShift =
        !shiftFilter || !job.shift || job.shift === shiftFilter;
      // Recência: vagas com data conhecida e mais de 3 meses não aparecem
      // (o servidor já descarta, isto é só uma garantia no cliente).
      const matchRecency = !isJobOlderThanMonths(job);
      return (
        matchSource &&
        matchMode &&
        matchLocation &&
        matchProximity &&
        matchPcd &&
        matchContract &&
        matchShift &&
        matchRecency
      );
    });
    // Vagas com cidade conhecida primeiro (prioriza fontes que informam
    // cidade); dentro de cada grupo, mantém a ordem por match.
    const isBrowse = !query.trim();
    const boostOf = (job: ExternalJob) =>
      isBrowse ? personalBoostForJob(job, searchHistory).boost : 0;
    return [...filtered].sort((a, b) => {
      // Vagas novas da última atualização sobem para o topo da lista.
      // Só entram aqui as que já passaram por todos os filtros acima: uma
      // vaga nova fora dos filtros não é empurrada para cima.
      const aNew = newJobIds.has(a.id);
      const bNew = newJobIds.has(b.id);
      if (aNew !== bNew) return aNew ? -1 : 1;
      if (isBrowse) {
        // Feed vazio: o que a pessoa mais busca sobe, sem esconder as mais
        // recentes das outras áreas — recência decide o resto.
        const boostDiff = boostOf(b) - boostOf(a);
        if (boostDiff !== 0) return boostDiff;
        const dateDiff = publishedAtMs(b) - publishedAtMs(a);
        if (dateDiff !== 0) return dateDiff;
      }
      const aKnown = !isGenericLocation(a.location);
      const bKnown = !isGenericLocation(b.location);
      if (aKnown !== bKnown) return aKnown ? -1 : 1;
      return b.matchScore - a.matchScore;
    });
  }, [
    jobsWithDistance,
    sourceFilter,
    workModeFilter,
    location,
    proximityKm,
    proximityActive,
    hasProximityBase,
    pcdFilter,
    pcdDisabilityType,
    pcdDisabilityOther,
    contractFilter,
    shiftFilter,
    newJobIds,
    query,
    searchHistory,
  ]);

  /** Boost pessoal por vaga (só vale no feed vazio) + termos em destaque. */
  const personalBoosts = useMemo(() => {
    if (!result || query.trim()) return new Map<string, number>();
    const map = new Map<string, number>();
    for (const job of jobsWithDistance) {
      const { boost } = personalBoostForJob(job, searchHistory);
      if (boost > 0) map.set(job.id, boost);
    }
    return map;
  }, [result, jobsWithDistance, query, searchHistory]);

  const interestTerms = useMemo(
    () =>
      !query.trim() && hasSearchHistory(searchHistory)
        ? topInterestTerms(searchHistory, 2)
        : [],
    [query, searchHistory],
  );

  /** Vagas novas que estão visíveis agora (após todos os filtros). */
  const visibleNewCount = useMemo(
    () => visibleJobs.filter((job) => newJobIds.has(job.id)).length,
    [visibleJobs, newJobIds],
  );

  /** Contadores por fonte das vagas realmente exibidas (após todos os filtros). */
  const displayedSourceCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const job of visibleJobs) {
      const key = `${job.source}|${job.sourceLabel}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [visibleJobs]);

  const displayedCountForSource = (src: JobSourceStatus): number => {
    if (src.label.includes('Gemini') || src.label.includes('Google Search')) {
      let total = 0;
      for (const [key, count] of displayedSourceCounts) {
        if (
          key.startsWith('gupy|') ||
          key.startsWith('linkedin|') ||
          key.startsWith('indeed|') ||
          key.startsWith('ciee|')
        ) {
          total += count;
        }
      }
      return total;
    }
    return displayedSourceCounts.get(`${src.source}|${src.label}`) ?? 0;
  };

  const specificLocation = isSpecificLocation(location);
  const onsiteVisibleCount = visibleJobs.filter(
    (job) => job.workMode !== 'Remoto',
  ).length;
  const remoteVisibleCount = visibleJobs.length - onsiteVisibleCount;
  const onlyRemoteNotice =
    result !== null &&
    specificLocation &&
    visibleJobs.length > 0 &&
    onsiteVisibleCount === 0;

  const activeFilterLabels = useMemo(() => {
    const labels: string[] = [];
    if (sourceFilter !== 'todas') labels.push(`portal ${sourceFilter}`);
    if (workModeFilter) labels.push(workModeFilter);
    if (proximityKm < MAX_PROXIMITY_KM)
      labels.push(`até ${proximityKm} km de ${baseLocation || 'sua cidade'}`);
    if (pcdFilter === 'pcd') {
      const typeLabel = disabilityTypeLabel(
        pcdDisabilityType,
        pcdDisabilityOther,
      );
      labels.push(typeLabel ? `PCD — ${typeLabel}` : 'PCD');
    }
    if (pcdFilter === 'nao-pcd') labels.push('não PCD');
    if (contractFilter) labels.push(contractFilter);
    if (shiftFilter) labels.push(`turno ${shiftFilter.toLowerCase()}`);
    return labels;
  }, [
    sourceFilter,
    workModeFilter,
    proximityKm,
    baseLocation,
    pcdFilter,
    pcdDisabilityType,
    pcdDisabilityOther,
    contractFilter,
    shiftFilter,
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl text-ink sm:text-3xl">Vagas Reais</h1>
            <SectionHelpButton section="vagas" />
          </div>
          <p className="mt-1 text-sm text-muted">
            Busque vagas abertas em tempo real, veja o match com seu currículo e gere uma versão sob medida em 1 clique.
          </p>
        </div>

        {!hasResumeContent && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpenImport}
              className="btn-secondary min-h-0 px-3 py-2 text-xs"
            >
              Enviar meu currículo
            </button>
            <button
              type="button"
              onClick={onUseSampleProfile}
              className="btn-soft min-h-0 px-3 py-2 text-xs"
            >
              Carregar exemplo
            </button>
          </div>
        )}
      </div>

      {/* Abas: buscar vagas / vagas salvas */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Vagas">
        <button
          type="button"
          role="tab"
          aria-selected={!savedOnly}
          onClick={() => setSavedOnly(false)}
          className={`rounded-full border px-4 py-1.5 text-xs font-medium transition-colors ${
            !savedOnly
              ? 'border-accent bg-accent-soft text-accent-strong'
              : 'border-line bg-card text-muted hover:text-ink'
          }`}
        >
          Buscar vagas
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={savedOnly}
          onClick={() => setSavedOnly(true)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-medium transition-colors ${
            savedOnly
              ? 'border-accent bg-accent-soft text-accent-strong'
              : 'border-line bg-card text-muted hover:text-ink'
          }`}
        >
          <Heart className={`h-3.5 w-3.5 ${savedOnly ? 'fill-current' : ''}`} />
          Salvas ({savedJobs.length})
        </button>
      </div>

      {/* Formulário de busca */}
      <form onSubmit={handleSubmit} className="editorial-card p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-6">
            <label
              htmlFor="jobs-query-input"
              className="mb-1 block text-xs font-medium text-muted"
            >
              Cargo, área ou tecnologia
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                id="jobs-query-input"
                type="text"
                value={query}
                onChange={(e) => {
                  // Digitar pausa a atualização automática por 3 s.
                  lastTypingRef.current = Date.now();
                  setQuery(e.target.value);
                }}
                placeholder="Ex.: Desenvolvedor React, Analista de RH, Estágio TI"
                className="field-input pl-9"
              />
            </div>
          </div>

          <div className="sm:col-span-3">
            <label
              htmlFor="jobs-location-input"
              className="mb-1 block text-xs font-medium text-muted"
            >
              Localidade
            </label>
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                id="jobs-location-input"
                type="text"
                value={location}
                onChange={(e) => {
                  lastTypingRef.current = Date.now();
                  setLocation(e.target.value);
                }}
                placeholder="Brasil ou São Paulo"
                className="field-input pl-9"
              />
            </div>
            <p className="mt-1 text-[11px] text-muted">
              Vale cidade, UF ou estado — ex.: Mogi das Cruzes, Mogi, SP ou São Paulo.
            </p>
            <p className="mt-1 text-[11px] text-muted">
              Sem preencher nada, mostramos as vagas mais recentes de todas as áreas.
            </p>
          </div>

          <div className="flex items-end sm:col-span-3">
            <button
              type="submit"
              disabled={searching}
              className="btn-primary w-full"
            >
              {searching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Buscando...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Buscar vagas reais
                </>
              )}
            </button>
          </div>
        </div>

        {/* Filtros rápidos sempre visíveis, logo abaixo do botão de busca:
            os filtros mais usados sem precisar abrir a caixa "Filtros".
            O card completo continua fechado por padrão no celular. */}
        <div className="mt-3 flex flex-wrap items-center gap-2" aria-label="Filtros rápidos">
          <span className="text-xs text-muted">Filtrar:</span>
          <FilterChip
            active={workModeFilter === 'Remoto'}
            onClick={() =>
              setWorkModeFilter(workModeFilter === 'Remoto' ? '' : 'Remoto')
            }
          >
            Remoto
          </FilterChip>
          <FilterChip
            active={workModeFilter === 'Híbrido'}
            onClick={() =>
              setWorkModeFilter(workModeFilter === 'Híbrido' ? '' : 'Híbrido')
            }
          >
            Híbrido
          </FilterChip>
          <FilterChip
            active={workModeFilter === 'Presencial'}
            onClick={() =>
              setWorkModeFilter(
                workModeFilter === 'Presencial' ? '' : 'Presencial',
              )
            }
          >
            Presencial
          </FilterChip>
          <FilterChip
            active={pcdFilter === 'pcd'}
            onClick={() => handlePcdFilter(pcdFilter === 'pcd' ? 'todos' : 'pcd')}
          >
            PCD
          </FilterChip>
          <FilterChip
            active={contractFilter === 'Estágio'}
            onClick={() => handleContractFilter('Estágio')}
          >
            Estágio
          </FilterChip>
          <FilterChip
            active={contractFilter === 'Jovem Aprendiz'}
            onClick={() => handleContractFilter('Jovem Aprendiz')}
          >
            Jovem Aprendiz
          </FilterChip>
          <FilterChip
            active={contractFilter === 'CLT'}
            onClick={() => handleContractFilter('CLT')}
          >
            CLT
          </FilterChip>
          {hasActiveQuickFilters && (
            <button
              type="button"
              onClick={clearQuickFilters}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              <X className="h-3.5 w-3.5" />
              Limpar
            </button>
          )}
        </div>

        {/* Ao selecionar PCD, aparecem as opções do tipo de deficiência */}
        {pcdFilter === 'pcd' && (
          <PcdTypeOptions
            value={pcdDisabilityType}
            other={pcdDisabilityOther}
            onChange={setPcdDisabilityType}
            onOtherChange={setPcdDisabilityOther}
          />
        )}

        {/* Sugestões rápidas baseadas no currículo */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">
            {hasResumeContent ? 'Do seu perfil:' : 'Sugestões:'}
          </span>
          {quickQueries.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setQuery(item);
                void executeSearch(item, location);
              }}
              className="rounded-full border border-line bg-track/60 px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent-strong"
            >
              {item}
            </button>
          ))}
        </div>
      </form>

      {/* Filtros logo após a busca: ficam no lugar deles e rolam junto com a página */}
      {result && !savedOnly && (
        <>
          <section className="editorial-card space-y-4 p-5">
            <div className="flex items-center justify-between gap-2 sm:hidden">
              <button
                type="button"
                onClick={() => setFiltersOpen((prev) => !prev)}
                aria-expanded={filtersOpen}
                className="flex items-center gap-2 text-sm font-semibold text-ink"
              >
                <SlidersHorizontal className="h-4 w-4 text-accent" />
                Filtros
                {activeFilterLabels.length > 0 && (
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-strong">
                    {activeFilterLabels.length} ativo(s)
                  </span>
                )}
                {filtersOpen ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>
            </div>
            <div className={filtersOpen ? 'block space-y-4' : 'hidden space-y-4 sm:block'}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {result.sources.map((src) => (
                  <span
                    key={src.source + src.label}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                      src.status === 'ok'
                        ? 'border-line bg-track/60 text-ink'
                        : src.status === 'requires_gemini'
                          ? 'border-accent/30 bg-accent-soft/50 text-accent-strong'
                          : 'border-line bg-neutral-soft text-muted'
                    }`}
                    title={src.note || ''}
                  >
                    <span>{src.label}:</span>
                    <strong className="tabular-nums">
                      {src.status === 'requires_gemini'
                        ? 'atalho / Gemini'
                        : displayedCountForSource(src)}
                    </strong>
                  </span>
                ))}
              </div>

              {!aiSettings.apiKey.trim() && !envKeyConfigured && (
                <button
                  type="button"
                  onClick={onOpenAiConfig}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Conectar Gemini (chave grátis) para incluir Indeed & CIEE na busca
                </button>
              )}
            </div>

            {/* Atalhos diretos pré-filtrados para todos os portais */}
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <span className="text-xs text-muted">Abrir busca direta:</span>
              {result.portalLinks.map((link) => (
                <a
                  key={link.source}
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  title={link.note}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-3 py-1 text-xs font-medium text-ink transition-colors hover:border-accent hover:text-accent-strong"
                >
                  {link.label}
                  <ExternalLink className="h-3 w-3 text-muted" />
                </a>
              ))}
            </div>

            {/* Filtros por portal / modalidade */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['todas', 'Todas'],
                    ['gupy', 'Gupy'],
                    ['linkedin', 'LinkedIn'],
                    ['infojobs', 'InfoJobs'],
                    ['catho', 'Catho'],
                    ['vagascom', 'Vagas.com'],
                    ['empregoscom', 'Empregos.com'],
                    ['remotar', 'Remotar'],
                    ['remotive', 'Remotive'],
                    ['web', 'Comunidades / Web'],
                    ['indeed', 'Indeed / CIEE'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSourceFilter(key)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      sourceFilter === key
                        ? 'border-accent bg-accent-soft text-accent-strong'
                        : 'border-line bg-card text-muted hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                value={workModeFilter}
                onChange={(e) =>
                  setWorkModeFilter(e.target.value as ExternalJob['workMode'])
                }
                aria-label="Filtrar por modelo de trabalho"
                className="field-input w-auto py-1.5 text-xs"
              >
                <option value="">Todas as modalidades</option>
                <option value="Remoto">Remoto</option>
                <option value="Híbrido">Híbrido</option>
                <option value="Presencial">Presencial</option>
              </select>
            </div>

            {/* Proximidade */}
            <div className="border-t border-line pt-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label
                  htmlFor="jobs-proximity-range"
                  className="text-xs font-medium text-ink"
                >
                  Proximidade —{' '}
                  {proximityActive ? (
                    <>
                      até{' '}
                      <strong className="text-accent-strong tabular-nums">
                        {proximityKm} km
                      </strong>{' '}
                      de {baseLocation || 'sua cidade'}
                    </>
                  ) : (
                    <strong className="text-accent-strong">
                      sem limite de distância
                    </strong>
                  )}
                  {geoStatus === 'done' && geoCity
                    ? ' — você está aqui (aprox.)'
                    : ''}
                </label>
                <span className="text-[11px] text-muted">
                  Com um limite ativo, só aparecem vagas com distância conhecida dentro do limite — além das remotas, que valem de qualquer lugar.
                </span>
              </div>
              <input
                id="jobs-proximity-range"
                type="range"
                min={0}
                max={MAX_PROXIMITY_KM}
                step={5}
                value={proximityKm}
                onChange={(e) => setProximityKm(Number(e.target.value))}
                className="mt-2 w-full accent-[#2563eb]"
                aria-label="Distância máxima em quilômetros"
              />
              {proximityActive && !hasProximityBase && (
                <p className="mt-1 text-[11px] font-medium text-warn">
                  Para o filtro de distância funcionar, informe sua cidade no campo Localidade ou toque em “Usar minha localização”.
                </p>
              )}
              <div className="flex justify-between text-[11px] text-muted tabular-nums">
                <span>0 km (só a cidade)</span>
                <span>75 km</span>
                <span>sem limite</span>
              </div>
            </div>

            {/* Filtros rápidos */}
            <div className="space-y-3 border-t border-line pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-20 shrink-0 text-xs font-medium text-muted">PCD</span>
                <FilterChip
                  active={pcdFilter === 'todos'}
                  onClick={() => handlePcdFilter('todos')}
                >
                  Todas
                </FilterChip>
                <FilterChip
                  active={pcdFilter === 'pcd'}
                  onClick={() => handlePcdFilter('pcd')}
                >
                  PCD
                </FilterChip>
                <FilterChip
                  active={pcdFilter === 'nao-pcd'}
                  onClick={() => handlePcdFilter('nao-pcd')}
                >
                  Não PCD
                </FilterChip>
              </div>
              {pcdFilter === 'pcd' && (
                <div className="pl-0 sm:pl-[5.5rem]">
                  <PcdTypeOptions
                    value={pcdDisabilityType}
                    other={pcdDisabilityOther}
                    onChange={setPcdDisabilityType}
                    onOtherChange={setPcdDisabilityOther}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span className="w-20 shrink-0 text-xs font-medium text-muted">Modalidade</span>
                <FilterChip
                  active={workModeFilter === ''}
                  onClick={() => setWorkModeFilter('')}
                >
                  Todas
                </FilterChip>
                <FilterChip
                  active={workModeFilter === 'Remoto'}
                  onClick={() => setWorkModeFilter('Remoto')}
                >
                  Home Office / Remoto
                </FilterChip>
                <FilterChip
                  active={workModeFilter === 'Híbrido'}
                  onClick={() => setWorkModeFilter('Híbrido')}
                >
                  Híbrido
                </FilterChip>
                <FilterChip
                  active={workModeFilter === 'Presencial'}
                  onClick={() => setWorkModeFilter('Presencial')}
                >
                  Presencial
                </FilterChip>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="w-20 shrink-0 text-xs font-medium text-muted">Contrato</span>
                <FilterChip
                  active={contractFilter === ''}
                  onClick={() => handleContractFilter('')}
                >
                  Todos
                </FilterChip>
                <FilterChip
                  active={contractFilter === 'Estágio'}
                  onClick={() => handleContractFilter('Estágio')}
                >
                  Estágio
                </FilterChip>
                <FilterChip
                  active={contractFilter === 'Jovem Aprendiz'}
                  onClick={() => handleContractFilter('Jovem Aprendiz')}
                >
                  Jovem Aprendiz
                </FilterChip>
                <FilterChip
                  active={contractFilter === 'CLT'}
                  onClick={() => handleContractFilter('CLT')}
                >
                  CLT
                </FilterChip>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="w-20 shrink-0 text-xs font-medium text-muted">Turno</span>
                <FilterChip
                  active={shiftFilter === ''}
                  onClick={() => setShiftFilter('')}
                >
                  Todos
                </FilterChip>
                {(['Diurno', 'Matutino', 'Vespertino', 'Noturno'] as const).map(
                  (shift) => (
                    <FilterChip
                      key={shift}
                      active={shiftFilter === shift}
                      onClick={() => setShiftFilter(shift)}
                    >
                      {shift}
                    </FilterChip>
                  ),
                )}
              </div>

              {hasActiveQuickFilters && (
                <button
                  type="button"
                  onClick={clearQuickFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  <X className="h-3.5 w-3.5" />
                  Limpar filtros rápidos
                </button>
              )}
              <p className="text-[11px] text-muted">
                Modalidade, contrato e turno só escondem vagas que dizem o contrário do filtro — vagas sem essa informação continuam na lista.
              </p>
            </div>
            </div>
          </section>
        </>
      )}

      {/* Lista de vagas salvas (favoritas) */}
      {savedOnly && (
        <section aria-label="Vagas salvas">
          {savedJobs.length === 0 ? (
            <div className="editorial-card flex flex-col items-center justify-center px-6 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
                <Heart className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-xl text-ink">Nenhuma vaga salva ainda</h2>
              <p className="mt-1 max-w-lg text-sm text-muted">
                Toque no coração de uma vaga nos resultados da busca para
                guardá-la aqui e adaptar o currículo depois.
              </p>
              <button
                type="button"
                onClick={() => setSavedOnly(false)}
                className="btn-secondary mt-4 min-h-0 px-3 py-2 text-xs"
              >
                Buscar vagas
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {savedJobs.map(({ job }) => {
                const isAdapting = adaptingJobId === job.id;
                return (
                  <article
                    key={job.id}
                    className="editorial-card flex flex-col justify-between p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-strong">
                          {job.sourceLabel}
                        </span>
                        {job.workMode && (
                          <span className="rounded-full border border-line bg-track/50 px-2.5 py-0.5 text-[11px] font-medium text-muted">
                            {job.workMode}
                          </span>
                        )}
                        {job.matchScore > 0 && (
                          <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success-strong tabular-nums">
                            {job.matchScore}% match
                          </span>
                        )}
                      </div>
                      <h2 className="mt-3 text-lg text-ink leading-snug">{job.title}</h2>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {job.company} · {displayLocation(job.location)}
                        </span>
                      </p>
                      {job.salary && (
                        <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-success-soft px-2.5 py-1 text-sm font-bold text-success-strong tabular-nums">
                          <Banknote className="h-4 w-4" />
                          {job.salary}
                        </p>
                      )}
                      <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-ink/85">
                        {job.description}
                      </p>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      <button
                        type="button"
                        onClick={() => handleAdaptClick(job)}
                        disabled={isAdapting}
                        className="btn-primary flex-1 min-h-0 px-3 py-2 text-xs"
                      >
                        {isAdapting ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Preparando currículo...
                          </>
                        ) : (
                          <>
                            <Wand2 className="h-3.5 w-3.5" />
                            Adaptar currículo
                          </>
                        )}
                      </button>
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => handleJobInterest(job)}
                        className="btn-secondary min-h-0 px-3 py-2 text-xs"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Ver vaga
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          handleJobInterest(job);
                          onToggleSaveJob(job);
                        }}
                        className="btn-ghost min-h-0 px-2.5 py-2 text-xs"
                        title="Remover das salvas"
                        aria-label="Remover das vagas salvas"
                        aria-pressed
                      >
                        <Heart className="h-4 w-4 fill-danger text-danger" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Card de localização: só detecta a cidade se a pessoa autorizar */}
      <section className="editorial-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-medium text-ink">
            <MapPin className="h-4 w-4 text-accent-strong" />
            Usar minha localização?
          </h2>
          <p className="mt-1 text-xs text-muted">
            Toque para detectar sua cidade e usar ela como base do filtro de
            proximidade. Sua localização fica só no seu navegador — não é
            enviada a nenhum servidor.
          </p>
          {geoMessage && (
            <p className="mt-1 text-xs font-medium text-ink">{geoMessage}</p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          {geoStatus === 'done' && (
            <button
              type="button"
              onClick={() => {
                setGeoStatus('idle');
                setGeoCity('');
                setGeoMessage('');
              }}
              className="btn-ghost min-h-0 px-3 py-2 text-xs"
            >
              Limpar
            </button>
          )}
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={geoStatus === 'locating'}
            className="btn-secondary min-h-0 px-3 py-2 text-xs"
          >
            {geoStatus === 'locating' ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Detectando...
              </>
            ) : (
              <>
                <MapPin className="h-3.5 w-3.5" />
                Usar minha localização
              </>
            )}
          </button>
        </div>
      </section>

      {/* Estado antes da primeira busca */}
      {!result && !searching && !savedOnly && (
        <section className="editorial-card flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
            <Search className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-xl text-ink">
            Buscando as vagas mais recentes para você
          </h2>
          <p className="mt-1 max-w-lg text-sm text-muted">
            Consultamos ao vivo a <strong>Gupy</strong>, <strong>LinkedIn</strong>,{' '}
            <strong>InfoJobs</strong>, <strong>Catho</strong>,{' '}
            <strong>Vagas.com</strong>, <strong>Empregos.com</strong>,{' '}
            <strong>Remotar</strong> e <strong>Remotive</strong>, além de atalhos diretos para{' '}
            <strong>Indeed Brasil</strong> e <strong>CIEE</strong> (com busca automática via Google Search quando o Gemini estiver conectado).
          </p>
        </section>
      )}

      {/* Esqueleto com brilho enquanto a busca roda */}
      {searching && !result && (
        <div
          className="grid grid-cols-1 gap-4 lg:grid-cols-2"
          aria-label="Buscando vagas"
        >
          {[0, 1, 2, 3].map((n) => (
            <div
              key={n}
              className="stagger-in editorial-card space-y-3 p-5"
              style={{ '--i': n } as CSSProperties}
            >
              <div className="skeleton-shimmer h-4 w-1/3 rounded-full" />
              <div className="skeleton-shimmer h-5 w-3/4 rounded-field" />
              <div className="skeleton-shimmer h-3 w-1/2 rounded-field" />
              <div className="skeleton-shimmer h-3 w-2/3 rounded-field" />
            </div>
          ))}
        </div>
      )}

      {/* Cobertura por portal + atalhos diretos + filtros */}
      {result && !savedOnly && (
        <>
          {/* Contador: exibidas após todos os filtros, de encontradas no total */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p className="text-xs text-muted" aria-live="polite">
              {visibleJobs.length} exibida(s) de {jobsWithDistance.length}{' '}
              encontrada(s)
              {activeFilterLabels.length > 0 &&
                ` · filtros: ${activeFilterLabels.join(' · ')}`}
              {result.discardedOld ? (
                <>
                  {' · '}
                  {result.discardedOld} com mais de 3 meses não aparecem
                </>
              ) : null}
            </p>
            {lastUpdatedAt !== null && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                <span
                  aria-hidden="true"
                  className="inline-block h-1.5 w-1.5 rounded-full bg-success-strong"
                />
                {formatUpdatedAgo(lastUpdatedAt, nowTick)}
              </span>
            )}
            <button
              type="button"
              onClick={() => void refreshJobs()}
              disabled={refreshing}
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              {refreshing ? 'Atualizando...' : 'Atualizar agora'}
            </button>
            {visibleNewCount > 0 && (
              <button
                type="button"
                onClick={() => setNewJobIds(new Set())}
                className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-xs font-semibold text-success-strong"
                title="Toque para tirar o destaque das vagas novas"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {visibleNewCount === 1
                  ? '1 vaga nova'
                  : `${visibleNewCount} vagas novas`}
                <X className="h-3 w-3" />
              </button>
            )}
            {refreshError && (
              <span className="text-xs text-warn">
                Não foi possível atualizar agora — mostrando a lista anterior.
              </span>
            )}
          </div>

          {/* Por que o feed mostra mais de um assunto: aprendizado da conta */}
          {interestTerms.length > 0 && (
            <p className="text-xs text-muted">
              Mostrando mais de{' '}
              <strong className="text-ink">
                “{interestTerms.join('” e “')}”
              </strong>{' '}
              porque você busca bastante por isso.{' '}
              <button
                type="button"
                onClick={() => {
                  clearSearchHistory(storageKey);
                  setSearchHistory({ searches: [], words: [] });
                  onNotify('info', 'Esqueci o que você busca — o feed volta a mostrar só as mais recentes.');
                }}
                className="font-medium text-accent hover:underline"
              >
                Esquecer o que eu busco
              </button>
            </p>
          )}

          {/* Aviso quando só há vagas remotas para a cidade buscada */}
          {onlyRemoteNotice && (
            <div className="rounded-card border border-warn/40 bg-warn-soft/50 px-4 py-3 text-xs leading-relaxed text-ink">
              {proximityKm < MAX_PROXIMITY_KM ? (
                <>
                  Nenhuma vaga presencial ou híbrida dentro de{' '}
                  <strong className="tabular-nums">
                    {proximityKm} km de {location.trim()}
                  </strong>{' '}
                  — mostrando apenas {remoteVisibleCount} vaga(s) remota(s).
                </>
              ) : (
                <>
                  Nenhuma vaga presencial ou híbrida em{' '}
                  <strong>{location.trim()}</strong> — mostrando apenas{' '}
                  {remoteVisibleCount} vaga(s) remota(s). O filtro de distância
                  só vale para vagas presenciais.
                </>
              )}
            </div>
          )}

          {/* Lista de vagas */}
          {visibleJobs.length === 0 ? (
            <div className="editorial-card space-y-2 p-8 text-center text-sm text-muted">
              <p className="font-medium text-ink">
                Nenhuma vaga encontrada com esses filtros.
              </p>
              <p>
                {activeFilterLabels.length > 0
                  ? `Filtros ativos: ${activeFilterLabels.join(' · ')}. `
                  : ''}
                Os filtros só escondem vagas que dizem o contrário do que você escolheu — vagas sem essa informação continuam na lista. Exceção: com um limite de distância ativo, só entram vagas presenciais/híbridas com distância conhecida dentro do limite (e as remotas).
              </p>
              <p>
                Tente limpar os filtros rápidos, aumentar a distância ou buscar outro termo.
              </p>
              {result.discardedOld ? (
                <p>
                  Vagas publicadas há mais de 3 meses não aparecem no feed
                  ({result.discardedOld} descartada(s) nesta busca).
                </p>
              ) : null}
              {hasActiveQuickFilters && (
                <button
                  type="button"
                  onClick={clearQuickFilters}
                  className="btn-secondary mx-auto mt-1 min-h-0 px-3 py-2 text-xs"
                >
                  Limpar filtros rápidos
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {visibleJobs.map((job, idx) => {
                const isAdapting = adaptingJobId === job.id;
                return (
                  <article
                    key={job.id}
                    className={`stagger-in card-hover editorial-card flex flex-col justify-between p-5${
                      newJobIds.has(job.id) ? ' job-new' : ''
                    }`}
                    style={{ '--i': idx % 8 } as CSSProperties}
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {newJobIds.has(job.id) && (
                            <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-[11px] font-semibold text-success-strong">
                              Nova
                            </span>
                          )}
                          {alertJobIds.has(job.id) && (
                            <span
                              className="rounded-full bg-warn-soft px-2.5 py-0.5 text-[11px] font-semibold text-warn"
                              title="Esta vaga casa com um dos seus alertas"
                            >
                              Alerta
                            </span>
                          )}
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              SOURCE_BADGE_STYLES[job.source]
                            }`}
                            title={`Vaga publicada no portal ${job.sourceLabel}`}
                          >
                            {job.sourceLabel}
                          </span>
                          {personalBoosts.has(job.id) && (
                            <span
                              className="rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-strong"
                              title="Aparece mais para você porque você busca bastante por esse assunto"
                            >
                              Pra você
                            </span>
                          )}
                          {job.workMode && (
                            <span className="rounded-full border border-line bg-track/50 px-2.5 py-0.5 text-[11px] font-medium text-muted">
                              {job.workMode}
                            </span>
                          )}
                          {job.isPcd && (
                            <span className="rounded-full bg-info-soft px-2.5 py-0.5 text-[11px] font-semibold text-info">
                              PCD
                            </span>
                          )}
                          {job.contractType && (
                            <span className="rounded-full border border-line bg-track/50 px-2.5 py-0.5 text-[11px] font-medium text-muted">
                              {job.contractType}
                            </span>
                          )}
                          {job.shift && (
                            <span className="rounded-full border border-line bg-track/50 px-2.5 py-0.5 text-[11px] font-medium text-muted">
                              {job.shift}
                            </span>
                          )}
                          {job.publishedAt && (
                            <span className="text-[11px] text-muted tabular-nums">
                              {formatJobDate(job.publishedAt)}
                            </span>
                          )}
                        </div>

                        {job.matchScore > 0 && (
                          <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-xs font-semibold text-success-strong tabular-nums">
                            {job.matchScore}% match
                          </span>
                        )}
                      </div>

                      <h2 className="mt-3 text-lg text-ink leading-snug">
                        {job.title}
                      </h2>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-medium text-muted">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {job.company} · {displayLocation(job.location)}
                        </span>
                        {job.workMode !== 'Remoto' && job.distanceKm !== undefined && (
                          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-strong tabular-nums">
                            ≈ {job.distanceKm} km de {baseLocation || 'você'}
                          </span>
                        )}
                        {job.workMode !== 'Remoto' &&
                          job.distanceKm === undefined &&
                          hasProximityBase && (
                            <span className="rounded-full border border-line bg-track/50 px-2 py-0.5 text-[11px] font-medium text-muted">
                              distância desconhecida
                            </span>
                          )}
                      </p>

                      {job.workMode === 'Remoto' && specificLocation && (
                        <p className="mt-1 text-[11px] text-muted">
                          Vaga remota — pode ser feita de qualquer lugar, não é
                          uma vaga de {location.trim()}.
                        </p>
                      )}
                      {!job.salary && isGenericLocation(job.location) && (
                        <p className="mt-1 text-[11px] text-muted">
                          Salário e cidade não informados pela fonte.
                        </p>
                      )}

                      {job.salary && (
                        <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-success-soft px-2.5 py-1 text-sm font-bold text-success-strong tabular-nums">
                          <Banknote className="h-4 w-4" />
                          {job.salary}
                        </p>
                      )}

                      <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-ink/85">
                        {job.description}
                      </p>
                      {!job.hasFullDescription && (
                        <p className="mt-1.5 text-[11px] text-muted">
                          {isStaticHost()
                            ? 'Ao clicar em “Adaptar currículo”, usamos esta descrição — abra a vaga no portal para ver os requisitos completos e colar o que faltar.'
                            : 'Ao clicar em “Adaptar currículo”, buscamos os detalhes completos ou abrimos a vaga para você colar requisitos extras.'}
                        </p>
                      )}

                      {job.matchedKeywords.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1">
                          {job.matchedKeywords.slice(0, 4).map((kw) => (
                            <span
                              key={kw}
                              className="rounded-md bg-accent-soft/70 px-2 py-0.5 text-[11px] font-medium text-accent-strong"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      <button
                        type="button"
                        onClick={() => handleAdaptClick(job)}
                        disabled={isAdapting}
                        className="btn-primary flex-1 min-h-0 px-3 py-2 text-xs"
                      >
                        {isAdapting ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Preparando currículo...
                          </>
                        ) : (
                          <>
                            <Wand2 className="h-3.5 w-3.5" />
                            Adaptar currículo
                          </>
                        )}
                      </button>

                      <a
                        href={job.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-secondary min-h-0 px-3 py-2 text-xs"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Ver vaga
                      </a>

                      <button
                        type="button"
                        onClick={() => onOpenEmailApply(job)}
                        className="btn-secondary min-h-0 px-3 py-2 text-xs"
                        title="Candidatar por e-mail"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        E-mail
                      </button>

                      <button
                        type="button"
                        onClick={() => onSaveJobToApplications(job)}
                        className="btn-ghost min-h-0 px-2.5 py-2 text-xs"
                        title="Salvar em Candidaturas"
                      >
                        <BookmarkPlus className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleSaveJob(job)}
                        className="btn-ghost min-h-0 px-2.5 py-2 text-xs"
                        title={isSaved(job.id) ? 'Remover das salvas' : 'Salvar vaga (favoritar)'}
                        aria-label={isSaved(job.id) ? 'Remover das vagas salvas' : 'Salvar vaga'}
                        aria-pressed={isSaved(job.id)}
                      >
                        <Heart
                          className={`h-4 w-4 ${
                            isSaved(job.id) ? 'fill-danger text-danger' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Carregar mais vagas: refaz a busca pedindo o máximo por fonte */}
          {visibleJobs.length > 0 && resultLimit < MAX_RESULT_LIMIT && (
            <div className="flex flex-col items-center gap-1 pt-2">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={searching}
                className="btn-secondary"
              >
                {searching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Buscando mais vagas...
                  </>
                ) : (
                  'Carregar mais vagas'
                )}
              </button>
              <p className="text-[11px] text-muted">
                Mostrando {visibleJobs.length} de {jobsWithDistance.length}{' '}
                encontradas
                {isStaticHost()
                  ? ' nas fontes que respondem direto no navegador.'
                  : ' — carrega até 100 vagas por portal.'}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
