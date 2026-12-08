import { FormEvent, useMemo, useState } from 'react';
import {
  BookmarkPlus,
  ExternalLink,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Wand2,
} from 'lucide-react';
import {
  AiSettings,
  ExternalJob,
  JobSearchResponse,
  JobSource,
  ResumeDocument,
} from '@shared/types';
import { searchExternalJobs } from '../services/api';

interface JobsPageProps {
  resume: ResumeDocument;
  hasResumeContent: boolean;
  aiSettings: AiSettings;
  onAdaptFromExternalJob: (job: ExternalJob) => Promise<void>;
  onSaveJobToApplications: (job: ExternalJob) => void;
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
  web: 'bg-neutral-soft text-neutral',
};

export function JobsPage({
  resume,
  hasResumeContent,
  aiSettings,
  onAdaptFromExternalJob,
  onSaveJobToApplications,
  onOpenAiConfig,
  onOpenImport,
  onUseSampleProfile,
  onNotify,
}: JobsPageProps) {
  const defaultSuggestion = useMemo(() => {
    const firstRole = resume.content.experiences[0]?.role;
    const headline = resume.contact.headline?.split(/[&|·]/)[0]?.trim();
    return firstRole || headline || 'Desenvolvedor';
  }, [resume]);

  const [query, setQuery] = useState(defaultSuggestion);
  const [location, setLocation] = useState('Brasil');
  const [workModeFilter, setWorkModeFilter] = useState<ExternalJob['workMode']>('');
  const [sourceFilter, setSourceFilter] = useState<'todas' | JobSource>('todas');
  const [searching, setSearching] = useState(false);
  const [adaptingJobId, setAdaptingJobId] = useState<string | null>(null);
  const [result, setResult] = useState<JobSearchResponse | null>(null);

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

  const executeSearch = async (searchTerm: string, searchLoc: string) => {
    const cleanTerm = searchTerm.trim();
    if (cleanTerm.length < 2) {
      onNotify('error', 'Digite um cargo ou área com pelo menos 2 letras.');
      return;
    }

    setSearching(true);
    try {
      const data = await searchExternalJobs(
        {
          query: cleanTerm,
          location: searchLoc.trim() || 'Brasil',
          resumeContent: hasResumeContent ? resume.content : undefined,
        },
        aiSettings,
      );
      setResult(data);
      setSourceFilter('todas');
      onNotify(
        data.jobs.length > 0 ? 'success' : 'info',
        data.jobs.length > 0
          ? `${data.jobs.length} vagas reais encontradas para "${cleanTerm}".`
          : 'Nenhuma vaga retornada diretamente; experimente outro termo ou abra os atalhos abaixo.',
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Erro ao buscar vagas externas.',
      );
    } finally {
      setSearching(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void executeSearch(query, location);
  };

  const handleAdaptClick = async (job: ExternalJob) => {
    setAdaptingJobId(job.id);
    try {
      await onAdaptFromExternalJob(job);
    } finally {
      setAdaptingJobId(null);
    }
  };

  const visibleJobs = useMemo(() => {
    if (!result) return [];
    return result.jobs.filter((job) => {
      const matchSource =
        sourceFilter === 'todas'
          ? true
          : sourceFilter === 'indeed'
            ? job.source === 'indeed' || job.source === 'ciee'
            : job.source === sourceFilter;
      const matchMode = !workModeFilter || job.workMode === workModeFilter;
      return matchSource && matchMode;
    });
  }, [result, sourceFilter, workModeFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl text-ink sm:text-3xl">Vagas Reais</h1>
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
                onChange={(e) => setQuery(e.target.value)}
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
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Brasil ou São Paulo"
                className="field-input pl-9"
              />
            </div>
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

      {/* Estado antes da primeira busca */}
      {!result && !searching && (
        <section className="editorial-card flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
            <Search className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-xl text-ink">
            Pesquise vagas abertas agora
          </h2>
          <p className="mt-1 max-w-lg text-sm text-muted">
            Consultamos ao vivo a <strong>Gupy</strong>, <strong>LinkedIn</strong>,{' '}
            <strong>Remotar</strong> e <strong>Remotive</strong>, além de atalhos diretos para{' '}
            <strong>Indeed Brasil</strong> e <strong>CIEE</strong> (com busca automática via Google Search quando o Gemini estiver conectado).
          </p>
        </section>
      )}

      {/* Cobertura por portal + atalhos diretos + filtros */}
      {result && (
        <>
          <section className="editorial-card space-y-4 p-5">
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
                      {src.status === 'requires_gemini' ? 'atalho / Gemini' : src.count}
                    </strong>
                  </span>
                ))}
              </div>

              {!aiSettings.apiKey.trim() && (
                <button
                  type="button"
                  onClick={onOpenAiConfig}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Conectar Gemini para incluir Indeed & CIEE via Google Search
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

            {/* Filtros */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['todas', 'Todas'],
                    ['gupy', 'Gupy'],
                    ['linkedin', 'LinkedIn'],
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
          </section>

          {/* Lista de vagas */}
          {visibleJobs.length === 0 ? (
            <div className="editorial-card p-8 text-center text-sm text-muted">
              Nenhuma vaga encontrada com esses filtros. Tente limpar o filtro de portal ou buscar outro termo.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {visibleJobs.map((job) => {
                const isAdapting = adaptingJobId === job.id;
                return (
                  <article
                    key={job.id}
                    className="editorial-card flex flex-col justify-between p-5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                              SOURCE_BADGE_STYLES[job.source]
                            }`}
                          >
                            {job.sourceLabel}
                          </span>
                          {job.workMode && (
                            <span className="rounded-full border border-line bg-track/50 px-2.5 py-0.5 text-[11px] font-medium text-muted">
                              {job.workMode}
                            </span>
                          )}
                          {job.publishedAt && (
                            <span className="text-[11px] text-muted tabular-nums">
                              {job.publishedAt}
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
                      <p className="mt-0.5 text-xs font-medium text-muted">
                        {job.company} · {job.location}
                      </p>

                      <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-ink/85">
                        {job.description}
                      </p>
                      {!job.hasFullDescription && (
                        <p className="mt-1.5 text-[11px] text-muted">
                          Ao clicar em “Adaptar currículo”, buscamos os detalhes completos ou abrimos a vaga para você colar requisitos extras.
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
                        onClick={() => onSaveJobToApplications(job)}
                        className="btn-ghost min-h-0 px-2.5 py-2 text-xs"
                        title="Salvar em Candidaturas"
                      >
                        <BookmarkPlus className="h-4 w-4" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
