import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Globe,
  Lightbulb,
  Loader2,
  Mail,
  MessagesSquare,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  AccentPresetId,
  AdaptedResumeResult,
  AiSettings,
  ExternalJob,
  JobInput,
  ResumeDocument,
  TemplateId,
} from '@shared/types';
import { AI_SLOW_HINT } from '@shared/elapsedTime';
import { recommendStyleForJob } from '@shared/resumeThemes';
import {
  analyzeResumeCompanies,
  normalizeExperiences,
  verifyExperienceSplit,
} from '@shared/experienceUtils';
import { ResumePreview } from '../components/resume/ResumePreview';
import { InterviewTrainer } from '../components/interview/InterviewTrainer';
import { EmailApplyModal } from '../components/jobs/EmailApplyModal';
import { SectionHelpButton } from '../components/ui/HelpModal';
import { ElapsedTime } from '../components/ui/ElapsedTime';
import { ScoreRing } from '../components/ui/ScoreRing';
import { SAMPLE_JOBS } from '../data/samples';
import { adaptResumeForJob, fetchJobFromUrl } from '../services/api';

interface AdaptPageProps {
  resume: ResumeDocument;
  hasResumeContent: boolean;
  adaptedResumes: AdaptedResumeResult[];
  selectedAdaptedId: string | null;
  aiSettings: AiSettings;
  /** Chave automática do servidor (GEMINI_API_KEY): a adaptação já usa o Gemini sem chave pessoal. */
  envKeyConfigured: boolean;
  onSelectAdaptedId: (id: string | null) => void;
  onAddAdapted: (item: AdaptedResumeResult) => void;
  onUpdateAdapted: (
    id: string,
    updater: (prev: AdaptedResumeResult) => AdaptedResumeResult,
  ) => void;
  onRemoveAdapted: (id: string) => void;
  onChangeTemplate: (template: TemplateId) => void;
  onChangeAccent: (accent: AccentPresetId) => void;
  onSaveAsApplication: (adapted: AdaptedResumeResult) => void;
  onGoToLetter: (adapted: AdaptedResumeResult) => void;
  onRecordEmailApplication: (
    job: ExternalJob,
    email: string,
    adapted: AdaptedResumeResult,
  ) => void;
  onUseSampleProfile: () => void;
  onOpenImport: () => void;
  onOpenAiConfig: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
  incomingJob?: { job: JobInput; autoGenerate: boolean; token: number } | null;
  onConsumedIncomingJob?: () => void;
}

const EMPTY_JOB: JobInput = {
  title: '',
  company: '',
  location: '',
  workMode: '',
  url: '',
  description: '',
  language: 'pt-BR',
  tone: 'equilibrado',
};

export function AdaptPage({
  resume,
  hasResumeContent,
  adaptedResumes,
  selectedAdaptedId,
  aiSettings,
  envKeyConfigured,
  onSelectAdaptedId,
  onAddAdapted,
  onUpdateAdapted,
  onRemoveAdapted,
  onChangeTemplate,
  onChangeAccent,
  onSaveAsApplication,
  onGoToLetter,
  onRecordEmailApplication,
  onUseSampleProfile,
  onOpenImport,
  onOpenAiConfig,
  onNotify,
  incomingJob,
  onConsumedIncomingJob,
}: AdaptPageProps) {
  const [job, setJob] = useState<JobInput>(EMPTY_JOB);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [generating, setGenerating] = useState(false);
  // Treino de entrevista e candidatura por e-mail da versão adaptada ativa.
  const [trainerOpen, setTrainerOpen] = useState(false);
  const [emailApplyOpen, setEmailApplyOpen] = useState(false);
  // Etapa atual da análise — a adaptação prioriza fazer direito em vez
  // de ser instantânea: cada empresa é identificada e verificada antes
  // de entregar, e o usuário vê em que passo está.
  const [adaptStage, setAdaptStage] = useState<string | null>(null);
  const [insightTab, setInsightTab] = useState<'keywords' | 'changes' | 'edit'>(
    'keywords',
  );
  const [showManualAdjust, setShowManualAdjust] = useState(false);
  const lastHandledTokenRef = useRef<number | null>(null);

  const activeAdapted =
    adaptedResumes.find((item) => item.id === selectedAdaptedId) ??
    adaptedResumes[0] ??
    null;

  const activeStyleRec = useMemo(
    () => (activeAdapted ? recommendStyleForJob(activeAdapted.job) : undefined),
    [activeAdapted],
  );

  const runAdaptation = useCallback(
    async (targetJob: JobInput) => {
      if (!hasResumeContent) {
        onNotify('error', 'Envie ou carregue um currículo base primeiro.');
        return;
      }
      if (!targetJob.title.trim() && !targetJob.description.trim()) {
        onNotify('error', 'Informe ao menos o cargo da vaga para adaptar seu currículo.');
        return;
      }

      setGenerating(true);
      // Análise em várias passadas, com o passo visível: qualidade antes
      // de velocidade. Cada etapa faz trabalho de verdade; a pequena
      // pausa entre elas só deixa o passo aparecer na tela.
      const runStage = async (label: string) => {
        setAdaptStage(label);
        await new Promise((resolve) => setTimeout(resolve, 800));
      };
      try {
        const preparedJob: JobInput = {
          ...targetJob,
          title: targetJob.title.trim() || 'Vaga analisada',
          company: targetJob.company.trim() || 'Empresa alvo',
        };
        // Passada 1 — identificar: cada empresa do currículo base é
        // identificada antes de qualquer adaptação.
        await runStage('Identificando as empresas do seu currículo…');
        const companyAnalysis = analyzeResumeCompanies(resume.content);
        // Passada 2 — repartir: cada experiência fica com a sua empresa.
        await runStage('Separando cada experiência por empresa…');
        const analyzedContent = {
          ...resume.content,
          experiences: companyAnalysis.experiences,
        };
        // Passada 3 — adaptar (o motor Gemini leva segundos; o local é
        // rápido, mas a análise das empresas já foi feita com calma).
        setAdaptStage('Adaptando o conteúdo para a vaga…');
        const result = await adaptResumeForJob(
          analyzedContent,
          preparedJob,
          aiSettings,
        );
        // Passada 4 — verificação final antes de entregar: nenhuma
        // empresa pode sair daqui juntada com outra.
        setAdaptStage('Verificando cada empresa antes de entregar…');
        const verification = verifyExperienceSplit(
          result.tailoredContent.experiences,
        );
        const verifiedContent = verification.ok
          ? result.tailoredContent
          : {
              ...result.tailoredContent,
              experiences: normalizeExperiences(
                result.tailoredContent.experiences,
              ),
            };
        const styleRec = recommendStyleForJob(preparedJob);
        const created: AdaptedResumeResult = {
          ...result,
          tailoredContent: verifiedContent,
          id: `adapt-${Date.now()}`,
          createdAt: new Date().toISOString(),
          tailoredHeadline: result.tailoredHeadline || preparedJob.title,
          template: styleRec.template,
          accent: styleRec.accent,
        };
        onChangeTemplate(styleRec.template);
        onChangeAccent(styleRec.accent);
        onAddAdapted(created);
        onSelectAdaptedId(created.id);
        onNotify(
          'success',
          `Currículo adaptado (${created.afterScore}% de aderência)! Visual atualizado para a vaga.`,
        );
        // Aviso honesto quando a IA só concluiu após tentativas, com o
        // modelo leve ou no modo local por sobrecarga do Google.
        if (result.notice) onNotify('info', result.notice);
      } catch (err) {
        onNotify(
          'error',
          err instanceof Error ? err.message : 'Erro ao gerar currículo adaptado.',
        );
      } finally {
        setGenerating(false);
        setAdaptStage(null);
      }
    },
    [
      aiSettings,
      hasResumeContent,
      onAddAdapted,
      onChangeAccent,
      onChangeTemplate,
      onNotify,
      onSelectAdaptedId,
      resume.content,
    ],
  );

  useEffect(() => {
    if (!incomingJob || lastHandledTokenRef.current === incomingJob.token) {
      return;
    }
    lastHandledTokenRef.current = incomingJob.token;
    setJob(incomingJob.job);
    if (
      incomingJob.autoGenerate &&
      hasResumeContent &&
      (incomingJob.job.title.trim() || incomingJob.job.description.trim())
    ) {
      void runAdaptation(incomingJob.job);
    }
    onConsumedIncomingJob?.();
  }, [hasResumeContent, incomingJob, onConsumedIncomingJob, runAdaptation]);

  const handleFetchUrl = async () => {
    if (!job.url?.trim()) {
      onNotify('error', 'Cole o link da vaga antes de extrair.');
      return;
    }
    setFetchingUrl(true);
    try {
      const data = await fetchJobFromUrl(job.url.trim());
      setJob((prev) => ({
        ...prev,
        title: prev.title || data.title.split(/[|\-–]/)[0]?.trim() || prev.title,
        description: data.text,
      }));
      onNotify('success', 'Texto da vaga extraído do link! Revise e clique em gerar.');
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Não foi possível ler o link.',
      );
    } finally {
      setFetchingUrl(false);
    }
  };

  const handleGenerate = () => {
    void runAdaptation(job);
  };

  const handleAddMissingKeyword = (kw: string) => {
    if (!activeAdapted) return;
    onUpdateAdapted(activeAdapted.id, (prev) => ({
      ...prev,
      matchedKeywords: Array.from(new Set([...prev.matchedKeywords, kw])),
      missingKeywords: prev.missingKeywords.filter((k) => k !== kw),
      afterScore: Math.min(99, prev.afterScore + 2),
      tailoredContent: {
        ...prev.tailoredContent,
        skills: Array.from(new Set([kw, ...prev.tailoredContent.skills])),
      },
    }));
    onNotify('success', `"${kw}" adicionada às habilidades desta versão.`);
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl text-ink sm:text-3xl">
              Adaptar Currículo à Vaga
            </h1>
            <SectionHelpButton section="adaptar" />
          </div>
          <p className="mt-1 text-sm text-muted">
            A IA gera a versão sob medida sozinha — informe só o cargo e toque em
            Gerar currículo com IA. Você não precisa editar nada.
          </p>
        </div>

        {adaptedResumes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {adaptedResumes.slice(0, 8).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectAdaptedId(item.id);
                  if (item.template) onChangeTemplate(item.template);
                  if (item.accent) onChangeAccent(item.accent);
                }}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeAdapted?.id === item.id
                    ? 'border-accent bg-accent-soft text-accent-strong'
                    : 'border-line bg-card text-muted hover:text-ink'
                }`}
              >
                {item.job.title} · {item.afterScore}%
              </button>
            ))}
          </div>
        )}
      </div>

      {!hasResumeContent ? (
        <div className="no-print editorial-card flex flex-wrap items-center justify-between gap-4 border-accent/35 bg-accent-soft/35 p-5">
          <div>
            <h2 className="text-lg text-ink">Você ainda não carregou seu currículo base</h2>
            <p className="text-xs text-muted">
              Envie seu PDF ou carregue o perfil de exemplo para testar agora.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onOpenImport} className="btn-secondary">
              Enviar PDF / texto
            </button>
            <button type="button" onClick={onUseSampleProfile} className="btn-primary">
              Carregar exemplo
            </button>
          </div>
        </div>
      ) : (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-card-sm border border-line bg-card/85 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-ink">
            <span className="h-2 w-2 rounded-full bg-success" />
            <span>
              Currículo carregado:{' '}
              <strong>{resume.contact.fullName || 'Arquivo importado'}</strong> ·{' '}
              {resume.content.experiences.length} experiência(s) ·{' '}
              {resume.content.skills.length} habilidades
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenImport}
            className="font-medium text-accent hover:underline"
          >
            Trocar currículo
          </button>
        </div>
      )}

      {/* Formulário limpo da vaga */}
      <section className="no-print editorial-card p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
          <div className="grid w-full grid-cols-1 gap-3 sm:flex-1 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Cargo da vaga
              </label>
              <input
                type="text"
                value={job.title}
                onChange={(e) => setJob((prev) => ({ ...prev, title: e.target.value }))}
                placeholder="Ex.: Desenvolvedor(a) Front-end Pleno"
                className="field-input w-full py-3.5 text-base"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Empresa
              </label>
              <input
                type="text"
                value={job.company}
                onChange={(e) => setJob((prev) => ({ ...prev, company: e.target.value }))}
                placeholder="Ex.: Nubank"
                className="field-input w-full py-3.5 text-base"
              />
            </div>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:self-end">
            <button
              type="button"
              onClick={() => setJob(SAMPLE_JOBS[0])}
              className="btn-soft min-h-0 px-3 py-2 text-xs"
            >
              Exemplo: Front-end
            </button>
            <button
              type="button"
              onClick={() => setJob(SAMPLE_JOBS[1])}
              className="btn-soft min-h-0 px-3 py-2 text-xs"
            >
              Exemplo: Produto
            </button>
          </div>
        </div>

        <div className="mt-4">
          <label
            htmlFor="job-description-input"
            className="mb-1 block text-xs font-medium text-muted"
          >
            Descrição da vaga (opcional — ajuda a personalizar ainda mais)
          </label>
          <textarea
            id="job-description-input"
            rows={5}
            value={job.description}
            onChange={(e) =>
              setJob((prev) => ({ ...prev, description: e.target.value }))
            }
            placeholder="Se quiser, cole aqui os requisitos da vaga. Se deixar em branco, adaptamos pelo cargo informado..."
            className="field-input resize-y leading-relaxed"
          />
        </div>

        {/* Opções avançadas recolhíveis para manter a tela limpa */}
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-accent" />
            Mais opções (link da vaga, idioma, modelo e tom)
            {showAdvanced ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {showAdvanced && (
            <div className="mt-3 grid grid-cols-1 gap-3 rounded-card-sm border border-line bg-track/35 p-4 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label className="mb-1 block text-xs font-medium text-muted">
                  Link da vaga (extrai texto público)
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Globe className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                    <input
                      type="url"
                      value={job.url ?? ''}
                      onChange={(e) =>
                        setJob((prev) => ({ ...prev, url: e.target.value }))
                      }
                      placeholder="https://empresa.gupy.io/jobs/..."
                      className="field-input pl-9"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleFetchUrl}
                    disabled={fetchingUrl}
                    className="btn-secondary shrink-0 min-h-0 px-3 py-2 text-xs"
                  >
                    {fetchingUrl ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      'Extrair'
                    )}
                  </button>
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">
                  Modelo
                </label>
                <select
                  value={job.workMode}
                  onChange={(e) =>
                    setJob((prev) => ({
                      ...prev,
                      workMode: e.target.value as JobInput['workMode'],
                    }))
                  }
                  className="field-input"
                >
                  <option value="">Qualquer</option>
                  <option value="Remoto">Remoto</option>
                  <option value="Híbrido">Híbrido</option>
                  <option value="Presencial">Presencial</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">
                  Idioma
                </label>
                <select
                  value={job.language}
                  onChange={(e) =>
                    setJob((prev) => ({
                      ...prev,
                      language: e.target.value as JobInput['language'],
                    }))
                  }
                  className="field-input"
                >
                  <option value="pt-BR">Português</option>
                  <option value="en">Inglês</option>
                  <option value="es">Espanhol</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">
                  Tom
                </label>
                <select
                  value={job.tone}
                  onChange={(e) =>
                    setJob((prev) => ({
                      ...prev,
                      tone: e.target.value as JobInput['tone'],
                    }))
                  }
                  className="field-input"
                >
                  <option value="equilibrado">Equilibrado</option>
                  <option value="tecnico">Técnico</option>
                  <option value="executivo">Executivo</option>
                  <option value="criativo">Criativo</option>
                </select>
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <button
            type="button"
            onClick={onOpenAiConfig}
            className="text-xs text-muted hover:text-ink"
          >
            {aiSettings.apiKey.trim()
              ? `Motor ativo: Gemini (${aiSettings.model}) · Alterar`
              : envKeyConfigured
                ? 'Motor ativo: Gemini (automático) · Sua chave (opcional)'
                : 'Motor ativo: Modo Local · Conectar Gemini (chave grátis, opcional)'}
          </button>

          <button
            type="button"
            id="btn-gerar-curriculo-ia"
            onClick={handleGenerate}
            disabled={
              generating ||
              !hasResumeContent ||
              (!job.title.trim() && !job.description.trim())
            }
            className="btn-primary w-full px-6 py-3 text-base sm:w-auto sm:px-8"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {adaptStage ?? 'Adaptando currículo...'}{' '}
                <ElapsedTime active={generating} />
              </>
            ) : (
              <>
                <Wand2 className="h-4 w-4" />
                Gerar currículo com IA
              </>
            )}
          </button>
        </div>
        <p className="mt-3 text-center text-[11px] text-muted sm:text-right">
          {generating
            ? AI_SLOW_HINT
            : 'Automático: a IA adapta título, resumo e habilidades sozinha — sem você editar nada. A análise leva alguns segundos: cada empresa é identificada e conferida antes de entregar.'}
        </p>
      </section>

      {/* Resultado adaptado com painel único de abas à esquerda e A4 à direita */}
      {activeAdapted && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <div className="no-print space-y-4 lg:col-span-5">
            <section className="editorial-card p-6">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                    Versão sob medida
                  </span>
                  <h2 className="mt-0.5 text-xl text-ink">
                    {activeAdapted.job.title}
                  </h2>
                  <p className="text-xs text-muted">
                    {activeAdapted.job.company}
                    {activeAdapted.job.workMode ? ` · ${activeAdapted.job.workMode}` : ''}
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-success-strong">
                    Gerado automaticamente pela IA — sem nenhuma edição manual
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveAdapted(activeAdapted.id)}
                  className="rounded p-1.5 text-muted hover:bg-danger-soft hover:text-danger"
                  title="Excluir esta versão"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4">
                <ScoreRing
                  score={activeAdapted.afterScore}
                  beforeScore={activeAdapted.beforeScore}
                  delta={activeAdapted.afterScore - activeAdapted.beforeScore}
                  subScores={activeAdapted.subScores}
                />
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onSaveAsApplication(activeAdapted)}
                  className="btn-secondary flex-1"
                >
                  <Briefcase className="h-4 w-4" />
                  Salvar vaga
                </button>
                <button
                  type="button"
                  onClick={() => onGoToLetter(activeAdapted)}
                  className="btn-soft flex-1"
                >
                  <Mail className="h-4 w-4" />
                  Gerar carta
                </button>
                <button
                  type="button"
                  onClick={() => setTrainerOpen(true)}
                  className="btn-soft flex-1"
                >
                  <MessagesSquare className="h-4 w-4" />
                  Treinar entrevista
                </button>
                <button
                  type="button"
                  onClick={() => setEmailApplyOpen(true)}
                  className="btn-secondary flex-1"
                >
                  <Mail className="h-4 w-4" />
                  Candidatar por e-mail
                </button>
              </div>
              <p className="mt-2 text-[11px] text-muted">
                Baixe o PDF no botão da barra fixa no rodapé da tela — o PDF vai para a pasta Downloads do seu celular ou computador.
              </p>
            </section>

            {/* Ajustes manuais — opcional, recolhido por padrão */}
            <section className="editorial-card p-5">
              <button
                type="button"
                onClick={() => setShowManualAdjust((prev) => !prev)}
                aria-expanded={showManualAdjust}
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <span>
                  <span className="block text-sm font-semibold text-ink">
                    Ajustar manualmente (opcional)
                  </span>
                  <span className="block text-[11px] text-muted">
                    Palavras-chave, dicas e edição do resumo — só se você
                    quiser mexer
                  </span>
                </span>
                {showManualAdjust ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-muted" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted" />
                )}
              </button>

              {showManualAdjust && (
                <div className="mt-4">
              <div className="flex rounded-field bg-track p-1">
                <button
                  type="button"
                  onClick={() => setInsightTab('keywords')}
                  className={`flex-1 rounded-[8px] px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    insightTab === 'keywords'
                      ? 'bg-card text-ink shadow-xs'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  Palavras-chave
                </button>
                <button
                  type="button"
                  onClick={() => setInsightTab('changes')}
                  className={`flex-1 rounded-[8px] px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    insightTab === 'changes'
                      ? 'bg-card text-ink shadow-xs'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  Ajustes & Dicas
                </button>
                <button
                  type="button"
                  onClick={() => setInsightTab('edit')}
                  className={`flex-1 rounded-[8px] px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    insightTab === 'edit'
                      ? 'bg-card text-ink shadow-xs'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  Editar resumo
                </button>
              </div>

              {insightTab === 'keywords' && (
                <div className="mt-4 space-y-4">
                  <div>
                    <h3 className="text-sm text-ink">
                      Encontradas no seu currículo ({activeAdapted.matchedKeywords.length})
                    </h3>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {activeAdapted.matchedKeywords.map((kw) => (
                        <span
                          key={kw}
                          className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success-strong"
                        >
                          <Check className="h-3 w-3" />
                          {kw}
                        </span>
                      ))}
                    </div>
                  </div>

                  {activeAdapted.missingKeywords.length > 0 && (
                    <div className="border-t border-line pt-4">
                      <h3 className="text-sm text-ink">
                        Ausentes no currículo ({activeAdapted.missingKeywords.length})
                      </h3>
                      <p className="mt-0.5 text-xs text-muted">
                        Clique para incluir somente se você dominar o tema.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {activeAdapted.missingKeywords.map((kw) => (
                          <button
                            key={kw}
                            type="button"
                            onClick={() => handleAddMissingKeyword(kw)}
                            className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2.5 py-1 text-xs font-medium text-warn transition-opacity hover:opacity-85"
                          >
                            <Plus className="h-3 w-3" />
                            {kw}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {insightTab === 'changes' && (
                <div className="mt-4 space-y-4">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-sm text-ink">
                      <Sparkles className="h-3.5 w-3.5 text-accent" />
                      O que foi adaptado
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-ink">
                      {activeAdapted.changesSummary.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="border-t border-line pt-3">
                    <h3 className="flex items-center gap-1.5 text-sm text-ink">
                      <Lightbulb className="h-3.5 w-3.5 text-cyan" />
                      Dicas para a entrevista
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-ink">
                      {activeAdapted.interviewTips.map((tip, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan" />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}

              {insightTab === 'edit' && (
                <div className="mt-4 space-y-4">
                  <div className="flex items-center justify-between gap-2 rounded-card border border-line bg-surface-soft px-3 py-2">
                    <div>
                      <div className="text-xs font-semibold text-ink">
                        Exibir Experiência Profissional
                      </div>
                      <div className="text-[11px] text-muted">
                        Escolha se o histórico em empresas entra nesta versão
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAdapted(activeAdapted.id, (prev) => ({
                          ...prev,
                          tailoredContent: {
                            ...prev.tailoredContent,
                            includeExperiences:
                              prev.tailoredContent.includeExperiences === false,
                          },
                        }))
                      }
                      className={`rounded-pill border px-3 py-1 text-[11px] font-semibold ${
                        activeAdapted.tailoredContent.includeExperiences !== false
                          ? 'border-accent bg-accent-soft text-accent-strong'
                          : 'border-line bg-card text-muted'
                      }`}
                    >
                      {activeAdapted.tailoredContent.includeExperiences !== false
                        ? 'Incluído'
                        : 'Oculto'}
                    </button>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">
                      Título profissional desta versão
                    </label>
                    <input
                      type="text"
                      value={
                        activeAdapted.tailoredHeadline ??
                        activeAdapted.job.title ??
                        ''
                      }
                      onChange={(e) =>
                        onUpdateAdapted(activeAdapted.id, (prev) => ({
                          ...prev,
                          tailoredHeadline: e.target.value,
                        }))
                      }
                      className="field-input text-xs"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">
                      Resumo profissional desta versão
                    </label>
                    <textarea
                      rows={4}
                      value={activeAdapted.tailoredContent.summary}
                      onChange={(e) =>
                        onUpdateAdapted(activeAdapted.id, (prev) => ({
                          ...prev,
                          tailoredContent: {
                            ...prev.tailoredContent,
                            summary: e.target.value,
                          },
                        }))
                      }
                      className="field-input resize-y text-xs leading-relaxed"
                    />
                  </div>

                  <div className="border-t border-line pt-3">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        Experiências desta versão (
                        {activeAdapted.tailoredContent.experiences.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateAdapted(activeAdapted.id, (prev) => ({
                            ...prev,
                            tailoredContent: {
                              ...prev.tailoredContent,
                              includeExperiences: true,
                              experiences: [
                                ...prev.tailoredContent.experiences,
                                {
                                  id: `exp-${Date.now()}`,
                                  role: '',
                                  company: '',
                                  location: '',
                                  startDate: '',
                                  endDate: '',
                                  current: false,
                                  bullets: [''],
                                },
                              ],
                            },
                          }))
                        }
                        className="inline-flex items-center gap-1 rounded-pill border border-accent-border bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent-strong hover:opacity-90"
                      >
                        <Plus className="h-3 w-3" />
                        Adicionar
                      </button>
                    </div>

                    {activeAdapted.tailoredContent.experiences.length === 0 ? (
                      <p className="text-[11px] text-muted">
                        Nenhuma experiência listada. Clique em &quot;+ Adicionar&quot; para incluir ou deixe o histórico oculto acima.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {activeAdapted.tailoredContent.experiences.map((exp, idx) => (
                          <div
                            key={exp.id}
                            className="space-y-1.5 rounded-card border border-line bg-surface-soft p-2.5"
                          >
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                placeholder="Cargo (ex: Auxiliar de Produção)"
                                value={exp.role}
                                onChange={(e) =>
                                  onUpdateAdapted(activeAdapted.id, (prev) => ({
                                    ...prev,
                                    tailoredContent: {
                                      ...prev.tailoredContent,
                                      experiences: prev.tailoredContent.experiences.map(
                                        (item, i) =>
                                          i === idx ? { ...item, role: e.target.value } : item,
                                      ),
                                    },
                                  }))
                                }
                                className="field-input flex-1 text-xs"
                              />
                              <button
                                type="button"
                                title="Remover experiência"
                                onClick={() =>
                                  onUpdateAdapted(activeAdapted.id, (prev) => ({
                                    ...prev,
                                    tailoredContent: {
                                      ...prev.tailoredContent,
                                      experiences: prev.tailoredContent.experiences.filter(
                                        (_, i) => i !== idx,
                                      ),
                                    },
                                  }))
                                }
                                className="rounded p-1 text-muted hover:bg-danger-soft hover:text-danger"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                placeholder="Empresa (ex: Nadir, C6, Mercado Livre)"
                                value={exp.company}
                                onChange={(e) =>
                                  onUpdateAdapted(activeAdapted.id, (prev) => ({
                                    ...prev,
                                    tailoredContent: {
                                      ...prev.tailoredContent,
                                      experiences: prev.tailoredContent.experiences.map(
                                        (item, i) =>
                                          i === idx
                                            ? { ...item, company: e.target.value }
                                            : item,
                                      ),
                                    },
                                  }))
                                }
                                className="field-input text-xs"
                              />
                              <input
                                type="text"
                                placeholder="Período (ex: 2023 - 2025)"
                                value={exp.startDate}
                                onChange={(e) =>
                                  onUpdateAdapted(activeAdapted.id, (prev) => ({
                                    ...prev,
                                    tailoredContent: {
                                      ...prev.tailoredContent,
                                      experiences: prev.tailoredContent.experiences.map(
                                        (item, i) =>
                                          i === idx
                                            ? { ...item, startDate: e.target.value }
                                            : item,
                                      ),
                                    },
                                  }))
                                }
                                className="field-input text-xs"
                              />
                            </div>
                            <textarea
                              rows={2}
                              placeholder="Principais atividades (1 por linha)"
                              value={exp.bullets.join('\n')}
                              onChange={(e) =>
                                onUpdateAdapted(activeAdapted.id, (prev) => ({
                                  ...prev,
                                  tailoredContent: {
                                    ...prev.tailoredContent,
                                    experiences: prev.tailoredContent.experiences.map(
                                      (item, i) =>
                                        i === idx
                                          ? { ...item, bullets: e.target.value.split('\n') }
                                          : item,
                                    ),
                                  },
                                }))
                              }
                              className="field-input resize-y text-xs"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
                </div>
              )}
            </section>
          </div>

          {/* Prévia A4 */}
          <div className="lg:col-span-7">
            <ResumePreview
              contact={{
                ...resume.contact,
                headline:
                  activeAdapted.tailoredHeadline ||
                  activeAdapted.job.title ||
                  resume.contact.headline,
              }}
              content={activeAdapted.tailoredContent}
              template={activeAdapted.template ?? resume.template}
              accent={activeAdapted.accent ?? resume.accent}
              onChangeTemplate={(template) => {
                onUpdateAdapted(activeAdapted.id, (prev) => ({
                  ...prev,
                  template,
                }));
                onChangeTemplate(template);
              }}
              onChangeAccent={(accent) => {
                onUpdateAdapted(activeAdapted.id, (prev) => ({
                  ...prev,
                  accent,
                }));
                onChangeAccent(accent);
              }}
              onToggleIncludeExperiences={(include) =>
                onUpdateAdapted(activeAdapted.id, (prev) => ({
                  ...prev,
                  tailoredContent: {
                    ...prev.tailoredContent,
                    includeExperiences: include,
                  },
                }))
              }
              onGoToEditExperiences={() => {
                setShowManualAdjust(true);
                setInsightTab('edit');
              }}
              recommendedNote={activeStyleRec?.reason}
              onNotify={onNotify}
              fileNameBase={`${resume.contact.fullName || 'curriculo'}-${activeAdapted.job.company || activeAdapted.job.title}`}
            />
          </div>
        </div>
      )}

      {trainerOpen && activeAdapted && (
        <InterviewTrainer
          job={{
            title: activeAdapted.job.title,
            company: activeAdapted.job.company,
            description: activeAdapted.job.description,
            location: activeAdapted.job.location,
            workMode: activeAdapted.job.workMode,
          }}
          resumeContent={resume.content}
          aiSettings={aiSettings}
          onClose={() => setTrainerOpen(false)}
          onNotify={onNotify}
        />
      )}

      {emailApplyOpen && activeAdapted && (
        <EmailApplyModal
          job={{
            id: `adapted-${activeAdapted.id}`,
            source: 'web',
            sourceLabel: 'Vaga adaptada',
            title: activeAdapted.job.title,
            company: activeAdapted.job.company,
            location: activeAdapted.job.location,
            workMode: activeAdapted.job.workMode,
            url: activeAdapted.job.url ?? '',
            description: activeAdapted.job.description,
            hasFullDescription: true,
            matchScore: activeAdapted.afterScore,
            matchedKeywords: activeAdapted.matchedKeywords,
          }}
          adaptedResume={activeAdapted}
          resume={resume}
          aiSettings={aiSettings}
          onClose={() => setEmailApplyOpen(false)}
          onApplied={(externalJob, email) => {
            setEmailApplyOpen(false);
            onRecordEmailApplication(externalJob, email, activeAdapted);
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
