import { KeyboardEvent, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Info,
  Linkedin,
  Loader2,
  PencilLine,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AccentPresetId,
  AiSettings,
  ResumeAnalysis,
  ResumeDocument,
  SECTION_LABELS,
  SectionKey,
  TemplateId,
} from '@shared/types';
import {
  formatBirthDateDisplay,
  formatPhoneBr,
  isValidBirthDate,
  isValidEmail,
  phoneDigits,
} from '@shared/contactUtils';
import { isSampleResume } from '@shared/sampleUtils';
import {
  DISABILITY_TYPES,
  formatPcdDisplay,
  sanitizeDisabilityOther,
} from '@shared/pcdUtils';
import { AI_SLOW_HINT, formatElapsedSeconds } from '@shared/elapsedTime';
import {
  formatSaveTime,
  isAnalysisStale,
  saveStatusText,
  type ServerSaveStatus,
} from '@shared/saveStatus';
import {
  countWords,
  DEFAULT_TEXT_LENGTH,
  getTextLengthMeta,
  TEXT_LENGTHS,
  type TextLength,
} from '@shared/textLength';
import {
  DEFAULT_TEXT_FORMATS,
  formatText,
  getTextFormat,
  TEXT_FORMATS,
  type TextFormat,
} from '@shared/textFormat';
import { ResumePreview } from '../components/resume/ResumePreview';
import { SectionHelpButton } from '../components/ui/HelpModal';
import { ElapsedTime, useElapsedTime } from '../components/ui/ElapsedTime';
import { ScoreRing } from '../components/ui/ScoreRing';
import { expandSectionWithFacts } from '@shared/localEngine';
import { analyzeResume, improveResumeSection } from '../services/api';

interface ResumePageProps {
  resume: ResumeDocument;
  analysis: ResumeAnalysis | null;
  aiSettings: AiSettings;
  /** Status do salvamento no servidor (App.tsx); o salvamento local no navegador é síncrono. */
  saveStatus: ServerSaveStatus;
  loggedIn: boolean;
  onUpdateResume: (
    updater: ResumeDocument | ((prev: ResumeDocument) => ResumeDocument),
  ) => void;
  /** "Aplicar" (App.tsx): salva na hora, sem esperar o debounce. */
  onApply: () => void;
  onSetAnalysis: (analysis: ResumeAnalysis | null) => void;
  onOpenImport: (mode: 'pdf' | 'paste' | 'linkedin') => void;
  onOpenAiConfig: () => void;
  onNotify: (
    type: 'success' | 'error' | 'info',
    message: string,
    undo?: { label?: string; onUndo: () => void },
  ) => void;
}

/**
 * Seletor de tamanho (Curto / Médio / Longo) para os textos com ajuda
 * da IA. Mostra a meta de palavras e linhas de cada opção.
 */
function LengthSelector({
  label,
  value,
  onChange,
}: {
  label: string;
  value: TextLength;
  onChange: (length: TextLength) => void;
}) {
  const meta = getTextLengthMeta(value);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] font-medium text-muted">Tamanho:</span>
      <div
        className="flex rounded-full border border-line bg-track/40 p-0.5"
        role="group"
        aria-label={`Tamanho do texto: ${label}`}
      >
        {TEXT_LENGTHS.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            title={`${option.label} — ${option.hint} (${option.lines})`}
            aria-pressed={value === option.id}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              value === option.id
                ? 'bg-accent-fill text-white'
                : 'text-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      <span className="text-[11px] text-muted">
        {meta.label} ({meta.hint} · {meta.lines})
      </span>
    </div>
  );
}

/** Contagem de palavras com aviso discreto quando passa do tamanho. */
function WordCount({ text, length }: { text: string; length: TextLength }) {
  const words = countWords(text);
  const meta = getTextLengthMeta(length);
  if (words === 0) return null;
  const over = words > meta.maxWords;
  return (
    <p
      className={`mt-1.5 text-[11px] ${
        over
          ? 'font-medium text-amber-600 dark:text-amber-400'
          : 'text-muted'
      }`}
    >
      {words} {words === 1 ? 'palavra' : 'palavras'}
      {over
        ? ` — acima do ${meta.label} (até ${meta.maxWords})`
        : ` · ${meta.label} (${meta.hint})`}
    </p>
  );
}

/**
 * Seletor de formato (Texto corrido / Em tópicos) para os campos do
 * currículo. Só muda a apresentação na prévia e no PDF — o conteúdo
 * (as palavras) continua o mesmo.
 */
function FormatSelector({
  label,
  value,
  onChange,
}: {
  label: string;
  value: TextFormat;
  onChange: (format: TextFormat) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] font-medium text-muted">Formato:</span>
      <div
        className="flex rounded-full border border-line bg-track/40 p-0.5"
        role="group"
        aria-label={`Formato do texto: ${label}`}
      >
        {TEXT_FORMATS.map((option) => (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            title={`${option.label} — ${option.hint}`}
            aria-pressed={value === option.id}
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              value === option.id
                ? 'bg-accent-fill text-white'
                : 'text-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Aviso discreto quando o texto é curto demais para virar tópicos. */
function FormatFallbackHint({ text, format }: { text: string; format: TextFormat }) {
  if (format !== 'topicos' || !text.trim()) return null;
  if (!formatText(text, format).fellBack) return null;
  return (
    <p className="mt-1.5 text-[11px] text-muted">
      Texto curto para tópicos — será mostrado como texto corrido.
    </p>
  );
}

export function ResumePage({
  resume,
  analysis,
  aiSettings,
  saveStatus,
  loggedIn,
  onUpdateResume,
  onApply,
  onSetAnalysis,
  onOpenImport,
  onOpenAiConfig,
  onNotify,
}: ResumePageProps) {
  const [rightTab, setRightTab] = useState<'analysis' | 'preview'>('analysis');
  const [skillInput, setSkillInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  // Tempo decorrido da análise: a IA pode levar até 2 minutos e a
  // tela mostrava só "Analisando..." sem indicar que estava viva.
  const analyzeElapsed = useElapsedTime(analyzing);
  const [improvingKey, setImprovingKey] = useState<string | null>(null);
  /** Prévia da expansão explícita do resumo ("Expandir com meus dados"). */
  const [expandPreview, setExpandPreview] = useState<{
    text: string;
    added: string[];
  } | null>(null);
  const [editingContact, setEditingContact] = useState(false);
  // Confirmação do botão "Aplicar" (hora do último clique) e contador
  // que força a prévia a remontar o papel com os valores atuais.
  const [appliedAt, setAppliedAt] = useState<string | null>(null);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [showManualEdit, setShowManualEdit] = useState(false);

  // A análise ATS é um retrato do currículo no momento do cálculo:
  // se o currículo for editado depois, ela fica desatualizada e vale
  // recalcular. Registra-se o updatedAt do currículo no momento em que
  // uma análise nova é calculada nesta sessão; uma análise carregada de
  // sessão anterior não tem como provar se está atual, então não é
  // acusada sem prova.
  const [analyzedAt, setAnalyzedAt] = useState<string | null>(null);
  const analyzingResumeAtRef = useRef<string | null>(null);
  const firstAnalysisRef = useRef(true);
  useEffect(() => {
    if (firstAnalysisRef.current) {
      firstAnalysisRef.current = false;
      return;
    }
    if (analysis) {
      setAnalyzedAt(analyzingResumeAtRef.current ?? resume.updatedAt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [analysis]);
  const analysisStale = isAnalysisStale(resume.updatedAt, analyzedAt);

  // A confirmação "Aplicado às HH:MM" vale até a próxima edição: ao
  // digitar de novo, volta o status do salvamento automático.
  useEffect(() => {
    if (appliedAt && resume.updatedAt > appliedAt) setAppliedAt(null);
  }, [resume.updatedAt, appliedAt]);

  // "Aplicar": atualiza o currículo na hora, sem esperar o salvamento
  // automático. (1) remonta o papel da prévia com os valores atuais
  // (vale também para formato e tamanho, que já estão no estado);
  // (2) mostra a prévia e traz o papel para a vista — no celular ele
  // fica abaixo do editor; (3) salva no servidor imediatamente
  // (onApply cancela o debounce e descarrega o salvamento local).
  const handleApply = () => {
    setPreviewNonce((n) => n + 1);
    setRightTab('preview');
    onApply();
    setAppliedAt(new Date().toISOString());
    document
      .getElementById('resume-preview-paper')
      ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const { contact, content } = resume;

  // Mesma regra de "tem currículo" do resto do site (useAppState):
  // nome, resumo, experiências ou habilidades. Um currículo vazio
  // não pode receber o aviso de "a IA já preencheu tudo".
  const resumeHasContent = Boolean(
    contact.fullName.trim() ||
      content.summary.trim() ||
      content.experiences.length > 0 ||
      content.skills.length > 0,
  );

  const updateContact = (field: keyof typeof contact, value: string) => {
    onUpdateResume((prev) => ({
      ...prev,
      contact: { ...prev.contact, [field]: value },
    }));
  };

  /** Atualiza vários campos de contato de uma vez (ex.: PCD + tipo). */
  const updateContactFields = (fields: Partial<typeof contact>) => {
    onUpdateResume((prev) => ({
      ...prev,
      contact: { ...prev.contact, ...fields },
    }));
  };

  const handleAnalyze = async () => {
    setAnalyzing(true);
    // Marca de qual versão do currículo esta análise é: se o usuário
    // editar enquanto o cálculo roda, a análise vale para a versão de
    // antes da edição (e o aviso de desatualização aparece).
    analyzingResumeAtRef.current = resume.updatedAt;
    try {
      const res = await analyzeResume(content, aiSettings);
      onSetAnalysis(res);
      setRightTab('analysis');
      onNotify(
        'success',
        `Análise concluída: nota ${res.overallScore} de 100 (${
          res.engine === 'gemini' ? 'Gemini' : 'Modo Local'
        }).`,
      );
      if (res.notice) onNotify('info', res.notice);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Erro ao analisar currículo.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  /** Tamanho (curto/médio/longo) salvo para cada campo com ajuda da IA. */
  const textLengthOf = (
    field: 'objective' | 'summary' | 'bullets',
  ): TextLength => content.textLengths?.[field] ?? DEFAULT_TEXT_LENGTH;

  const setTextLength = (
    field: 'objective' | 'summary' | 'bullets',
    length: TextLength,
  ) => {
    onUpdateResume((prev) => ({
      ...prev,
      content: {
        ...prev.content,
        textLengths: { ...prev.content.textLengths, [field]: length },
      },
    }));
  };

  /** Formato (texto corrido / em tópicos) salvo para cada campo. */
  const textFormatOf = (
    field: 'objective' | 'summary' | 'experiences' | 'education' | 'skills',
  ): TextFormat =>
    getTextFormat(
      content.textFormats?.[field],
      DEFAULT_TEXT_FORMATS[field],
    );

  const setTextFormat = (
    field: 'objective' | 'summary' | 'experiences' | 'education' | 'skills',
    format: TextFormat,
  ) => {
    onUpdateResume((prev) => ({
      ...prev,
      content: {
        ...prev.content,
        textFormats: { ...prev.content.textFormats, [field]: format },
      },
    }));
  };

  const handleImproveObjective = async () => {
    if (!content.objective.trim()) {
      onNotify(
        'info',
        'Escreva primeiro o seu objetivo — a IA só melhora o que você já escreveu, sem inventar.',
      );
      return;
    }
    const previousObjective = content.objective;
    const length = textLengthOf('objective');
    setImprovingKey('objective');
    try {
      const res = await improveResumeSection(
        'objective',
        content.objective,
        'Melhorar a clareza sem mudar a área, o cargo ou o nível desejado; não inventar qualificações.',
        aiSettings,
        length,
        content,
      );
      if (!res.improvedText.trim()) {
        onNotify('info', res.notes || 'A IA não devolveu um texto melhorado.');
        return;
      }
      onUpdateResume((prev) => ({
        ...prev,
        content: { ...prev.content, objective: res.improvedText },
      }));
      const objectiveWords = countWords(res.improvedText);
      const objectiveMeta = getTextLengthMeta(length);
      const objectiveShortWarning =
        objectiveMeta.minWords > 0 && objectiveWords < objectiveMeta.minWords
          ? ` Seu objetivo tem ${objectiveWords} palavras — abaixo do ${objectiveMeta.label} (${objectiveMeta.hint}).`
          : '';
      onNotify('success', `Objetivo aprimorado.${objectiveShortWarning}`, {
        label: 'Desfazer',
        onUndo: () => {
          onUpdateResume((prev) => ({
            ...prev,
            content: { ...prev.content, objective: previousObjective },
          }));
        },
      });
      if (res.notice) onNotify('info', res.notice);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Falha ao melhorar o objetivo.',
      );
    } finally {
      setImprovingKey(null);
    }
  };

  const handleImproveSummary = async () => {
    if (!content.summary.trim()) {
      onNotify(
        'info',
        'Escreva primeiro o seu resumo — a IA só melhora o que você já escreveu, sem inventar.',
      );
      return;
    }
    const previousSummary = content.summary;
    const length = textLengthOf('summary');
    setImprovingKey('summary');
    try {
      const res = await improveResumeSection(
        'summary',
        content.summary,
        'Deixar mais claro, forte em resultados e atraente para sistemas ATS.',
        aiSettings,
        length,
        content,
      );
      if (!res.improvedText.trim()) {
        onNotify('info', res.notes || 'A IA não devolveu um texto melhorado.');
        return;
      }
      onUpdateResume((prev) => ({
        ...prev,
        content: { ...prev.content, summary: res.improvedText },
      }));
      const summaryWords = countWords(res.improvedText);
      const summaryMeta = getTextLengthMeta(length);
      const summaryShortWarning =
        summaryMeta.minWords > 0 && summaryWords < summaryMeta.minWords
          ? ` Seu resumo tem ${summaryWords} palavras — abaixo do ${summaryMeta.label} (${summaryMeta.hint}). Use "Expandir com meus dados" para completar com o seu currículo.`
          : '';
      onNotify('success', `Resumo profissional aprimorado.${summaryShortWarning}`, {
        label: 'Desfazer',
        onUndo: () => {
          onUpdateResume((prev) => ({
            ...prev,
            content: { ...prev.content, summary: previousSummary },
          }));
        },
      });
      if (res.notice) onNotify('info', res.notice);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Falha ao melhorar o resumo.',
      );
    } finally {
      setImprovingKey(null);
    }
  };

  /**
   * Expansão explícita do resumo ("Expandir com meus dados"): o
   * "Melhorar com IA" nunca acrescenta fatos sozinho — aqui o usuário
   * vê ANTES o que será acrescentado (só fatos do currículo dele,
   * ligados ao objetivo) e só aplica se confirmar.
   */
  const handleExpandSummary = () => {
    if (!content.summary.trim()) {
      onNotify(
        'info',
        'Escreva primeiro o seu resumo — a expansão só usa o que você já escreveu, sem inventar.',
      );
      return;
    }
    const result = expandSectionWithFacts(
      'summary',
      content.summary,
      textLengthOf('summary'),
      content,
    );
    if (!result.canExpand) {
      onNotify('info', result.notes);
      return;
    }
    setExpandPreview({ text: result.expandedText, added: result.addedSentences });
  };

  const applyExpandSummary = () => {
    if (!expandPreview) return;
    const previousSummary = content.summary;
    const nextSummary = expandPreview.text;
    onUpdateResume((prev) => ({
      ...prev,
      content: { ...prev.content, summary: nextSummary },
    }));
    setExpandPreview(null);
    onNotify('success', 'Resumo expandido com dados do seu currículo.', {
      label: 'Desfazer',
      onUndo: () => {
        onUpdateResume((prev) => ({
          ...prev,
          content: { ...prev.content, summary: previousSummary },
        }));
      },
    });
  };

  const handleImproveBullets = async (expId: string) => {
    const target = content.experiences.find((e) => e.id === expId);
    if (!target) return;
    if (!target.bullets.join('\n').trim()) {
      onNotify(
        'info',
        'Escreva primeiro as entregas desta experiência — a IA só melhora o que você já escreveu, sem inventar.',
      );
      return;
    }
    const previousBullets = [...target.bullets];
    const length = textLengthOf('bullets');
    setImprovingKey(expId);
    try {
      const res = await improveResumeSection(
        'bullets',
        target.bullets.join('\n'),
        `Cargo: ${target.role} na ${target.company}. Usar verbos de ação e destacar entregas mensuráveis.`,
        aiSettings,
        length,
      );
      if (!res.improvedText.trim()) {
        onNotify('info', res.notes || 'A IA não devolveu tópicos melhorados.');
        return;
      }
      const nextBullets = res.improvedText
        .split(/\r?\n/)
        .map((line) => line.replace(/^[•\-*]\s*/, '').trim())
        .filter(Boolean);
      onUpdateResume((prev) => ({
        ...prev,
        content: {
          ...prev.content,
          experiences: prev.content.experiences.map((exp) =>
            exp.id === expId ? { ...exp, bullets: nextBullets } : exp,
          ),
        },
      }));
      onNotify('success', `Conquistas de "${target.role}" aprimoradas.`, {
        label: 'Desfazer',
        onUndo: () => {
          onUpdateResume((prev) => ({
            ...prev,
            content: {
              ...prev.content,
              experiences: prev.content.experiences.map((exp) =>
                exp.id === expId ? { ...exp, bullets: previousBullets } : exp,
              ),
            },
          }));
        },
      });
      if (res.notice) onNotify('info', res.notice);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Falha ao melhorar conquistas.',
      );
    } finally {
      setImprovingKey(null);
    }
  };

  const moveSection = (key: SectionKey, direction: -1 | 1) => {
    const order = [...content.sectionOrder];
    const index = order.indexOf(key);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= order.length) return;
    const [removed] = order.splice(index, 1);
    order.splice(targetIndex, 0, removed);
    onUpdateResume((prev) => ({
      ...prev,
      content: { ...prev.content, sectionOrder: order },
    }));
  };

  const addSkillFromInput = () => {
    const items = skillInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (items.length === 0) return;
    const nextSkills = Array.from(new Set([...content.skills, ...items]));
    onUpdateResume((prev) => ({
      ...prev,
      content: { ...prev.content, skills: nextSkills },
    }));
    setSkillInput('');
  };

  const handleSkillKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addSkillFromInput();
    }
  };

  const addExperience = () => {
    onUpdateResume((prev) => ({
      ...prev,
      content: {
        ...prev.content,
        experiences: [
          {
            id: `exp-${Date.now()}`,
            role: 'Novo cargo',
            company: 'Empresa',
            location: '',
            startDate: 'Jan/2024',
            endDate: 'Atual',
            current: true,
            bullets: ['Descreva sua principal entrega ou resultado mensurável aqui.'],
          },
          ...prev.content.experiences,
        ],
      },
    }));
  };

  const addEducation = () => {
    onUpdateResume((prev) => ({
      ...prev,
      content: {
        ...prev.content,
        education: [
          ...prev.content.education,
          {
            id: `edu-${Date.now()}`,
            degree: 'Curso / Graduação',
            institution: 'Instituição',
            period: '2020 – 2024',
            details: '',
          },
        ],
      },
    }));
  };

  const addLanguage = () => {
    onUpdateResume((prev) => ({
      ...prev,
      content: {
        ...prev.content,
        languages: [
          ...prev.content.languages,
          { id: `lang-${Date.now()}`, name: 'Inglês', level: 'Intermediário' },
        ],
      },
    }));
  };

  const addCertification = () => {
    onUpdateResume((prev) => ({
      ...prev,
      content: {
        ...prev.content,
        certifications: [
          ...prev.content.certifications,
          {
            id: `cert-${Date.now()}`,
            title: 'Certificação ou Projeto',
            issuer: 'Instituição / Plataforma',
            year: '2025',
            description: '',
          },
        ],
      },
    }));
  };

  return (
    <div className="space-y-6 pb-36">
      {isSampleResume(resume) && (
        <div className="no-print flex flex-col gap-3 rounded-card-sm border border-warn/40 bg-warn-soft/40 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-warn" />
            <p className="text-sm text-ink">
              <span className="font-semibold">
                Você está vendo o currículo de exemplo.
              </span>{' '}
              Importe o seu PDF para substituir pelo seu currículo de verdade.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenImport('pdf')}
            className="btn-primary shrink-0"
          >
            <Upload className="h-4 w-4" />
            Importar meu PDF
          </button>
        </div>
      )}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl text-ink sm:text-3xl">Meu Currículo Base</h1>
            <SectionHelpButton section="curriculo" />
          </div>
          <p className="mt-1 text-sm text-muted">
            Mantenha suas experiências completas aqui. Quando você adaptar para uma vaga, usamos esta base sem inventar informações.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            id="btn-enviar-curriculo"
            onClick={() => onOpenImport('pdf')}
            className="btn-secondary"
          >
            <Upload className="h-4 w-4" />
            Importar PDF / texto
          </button>
          <button
            type="button"
            id="btn-importar-linkedin"
            onClick={() => onOpenImport('linkedin')}
            className="btn-secondary"
          >
            <Linkedin className="h-4 w-4" />
            Importar do LinkedIn
          </button>
          <button
            type="button"
            id="btn-montar-manualmente"
            onClick={() => {
              setShowManualEdit(true);
              // Mostra o papel do currículo ao lado do editor: a prévia
              // é ao vivo, mas ficava escondida na aba de análise.
              setRightTab('preview');
              document
                .getElementById('manual-editor-toggle')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="btn-secondary"
          >
            <PencilLine className="h-4 w-4" />
            Montar manualmente
          </button>
          <button
            type="button"
            id="btn-analisar-curriculo"
            onClick={handleAnalyze}
            disabled={analyzing}
            className="btn-primary"
          >
            {analyzing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            Analisar currículo{' '}
            <ElapsedTime active={analyzing} />
          </button>
        </div>
      </div>

      {/* Aviso honesto sobre o estado do currículo: com o currículo
          vazio, dizer que "a IA já preencheu tudo" seria mentira — a
          prévia mostra "Adicione seu nome" e "0 experiência(s)". O
          aviso de preenchimento automático só aparece quando há de
          fato um currículo carregado; vazio, o estado vazio é dito
          com clareza. */}
      {resumeHasContent ? (
        <div className="no-print flex items-start gap-2.5 rounded-card border border-accent-border bg-accent-soft px-4 py-3 text-xs leading-relaxed text-accent-strong">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <strong>Automático:</strong> a IA já preencheu tudo a partir do
            seu PDF — você não precisa editar nada. A edição manual abaixo é
            só para quem quiser mexer.
          </p>
        </div>
      ) : (
        <div className="no-print flex items-start gap-2.5 rounded-card border border-line bg-card px-4 py-3 text-xs leading-relaxed text-muted">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            <strong>Nenhum currículo carregado ainda</strong> — importe seu
            PDF ou monte manualmente usando os botões acima.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Coluna Esquerda — Editor manual (opcional, recolhido por padrão) */}
        <div className="no-print space-y-5 lg:col-span-6">
          <button
            type="button"
            id="manual-editor-toggle"
            onClick={() => {
              // Ao abrir o editor manual, mostra o papel do currículo
              // ao lado: a prévia já é ao vivo (muda a cada tecla), mas
              // ficava escondida atrás da aba de análise — era por isso
              // que nada parecia mudar ao editar.
              if (!showManualEdit) setRightTab('preview');
              setShowManualEdit((prev) => !prev);
            }}
            aria-expanded={showManualEdit}
            className="editorial-card flex w-full items-center justify-between gap-2 p-4 text-left"
          >
            <span>
              <span className="block text-sm font-semibold text-ink">
                Ajustar manualmente (opcional)
              </span>
              <span className="block text-[11px] text-muted">
                Contato, objetivo, resumo, experiências, habilidades e
                formação — só se você quiser mexer
              </span>
            </span>
            {showManualEdit ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-muted" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-muted" />
            )}
          </button>

          {showManualEdit && (
            <>
              {/* Status do salvamento automático, visível enquanto edita:
                  a edição vai para a prévia na hora e é salva sozinha. */}
              <div className="flex flex-wrap items-center gap-2 rounded-card border border-line bg-card px-4 py-2.5 text-xs leading-relaxed text-muted">
                {saveStatus.state === 'saving' ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" />
                ) : saveStatus.state === 'error' ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-danger" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                )}
                <span className="min-w-0 flex-1">
                  {saveStatus.state === 'error'
                    ? saveStatusText(loggedIn, saveStatus, resume.updatedAt)
                    : appliedAt
                      ? `Aplicado às ${formatSaveTime(appliedAt)}`
                      : saveStatusText(loggedIn, saveStatus, resume.updatedAt)}
                </span>
                <button
                  type="button"
                  id="btn-aplicar-curriculo"
                  onClick={handleApply}
                  className="btn-primary min-h-0 shrink-0 px-3 py-1.5 text-xs"
                >
                  <Check className="h-3.5 w-3.5" />
                  Aplicar
                </button>
              </div>
          {/* Cabeçalho extraído do currículo (recolhido quando já preenchido) */}
          <section className="editorial-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-xl text-ink">
                  {contact.fullName || 'Cabeçalho do currículo'}
                </h2>
                {!editingContact && (contact.fullName || contact.email) && (
                  <p className="mt-0.5 text-xs text-muted">
                    {[
                      contact.headline,
                      contact.location,
                      formatBirthDateDisplay(contact.birthDate),
                      formatPcdDisplay(contact),
                      contact.email,
                      contact.phone,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Extraído automaticamente do seu currículo'}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2.5 py-1 text-[11px] font-medium text-success-strong">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Privado (não vai para a IA)
                </span>
                {(contact.fullName || contact.email) && (
                  <button
                    type="button"
                    onClick={() => setEditingContact((prev) => !prev)}
                    className="btn-secondary min-h-0 px-3 py-1.5 text-xs"
                  >
                    {editingContact ? 'Concluir' : 'Editar contato'}
                  </button>
                )}
              </div>
            </div>

            {(editingContact || (!contact.fullName && !contact.email)) && (
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Nome completo
                  </label>
                  <input
                    type="text"
                    value={contact.fullName}
                    onChange={(e) => updateContact('fullName', e.target.value)}
                    placeholder="Ex.: Lucas Almeida Ferreira"
                    className="field-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Título / Área de atuação
                  </label>
                  <input
                    type="text"
                    value={contact.headline}
                    onChange={(e) => updateContact('headline', e.target.value)}
                    placeholder="Ex.: Auxiliar Administrativo"
                    className="field-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={contact.email}
                    onChange={(e) => updateContact('email', e.target.value)}
                    placeholder="voce@exemplo.com.br"
                    className="field-input"
                  />
                  {contact.email.trim() && !isValidEmail(contact.email) && (
                    <p className="mt-1 text-[11px] font-medium text-danger">
                      E-mail incompleto: falta @ e domínio (ex.:
                      voce@exemplo.com). Corrija para ele aparecer no currículo.
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={contact.phone}
                    onChange={(e) =>
                      updateContact('phone', formatPhoneBr(e.target.value))
                    }
                    placeholder="(11) 99999-9999"
                    className="field-input"
                  />
                  {contact.phone.trim() && phoneDigits(contact.phone).length < 10 && (
                    <p className="mt-1 text-[11px] font-medium text-danger">
                      Telefone incompleto: use DDD + número, ex.: (11)
                      99269-0636.
                    </p>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Cidade e estado
                  </label>
                  <input
                    type="text"
                    value={contact.location}
                    onChange={(e) => updateContact('location', e.target.value)}
                    placeholder="São Paulo, SP"
                    className="field-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Data de nascimento (opcional)
                  </label>
                  <input
                    type="date"
                    value={contact.birthDate || ''}
                    onChange={(e) =>
                      updateContact('birthDate', e.target.value)
                    }
                    className="field-input"
                  />
                  {contact.birthDate &&
                    !isValidBirthDate(contact.birthDate) && (
                      <p className="mt-1 text-[11px] font-medium text-danger">
                        Data inválida: use uma data passada (ex.:
                        06/02/2006).
                      </p>
                    )}
                </div>
                {/* PCD (opcional): ao marcar, aparecem as opções do
                    tipo de deficiência. Só a própria pessoa marca —
                    importação e IA nunca preenchem isto. */}
                <div className="sm:col-span-2">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={contact.isPcd === true}
                      onChange={(e) =>
                        updateContactFields(
                          e.target.checked
                            ? { isPcd: true }
                            : {
                                isPcd: false,
                                disabilityType: '',
                                disabilityOther: '',
                              },
                        )
                      }
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[#2563eb]"
                    />
                    <span>
                      <span className="block text-xs font-medium text-ink">
                        Pessoa com deficiência (PCD) (opcional)
                      </span>
                      <span className="block text-[11px] text-muted">
                        Só marque se quiser que apareça no seu currículo,
                        para vagas PCD. Fica salvo só na sua conta.
                      </span>
                    </span>
                  </label>
                  {contact.isPcd === true && (
                    <div className="mt-3">
                      <span className="mb-1.5 block text-xs font-medium text-muted">
                        Qual é o tipo da sua deficiência?
                      </span>
                      <div
                        className="flex flex-wrap gap-1.5"
                        role="group"
                        aria-label="Tipo de deficiência"
                      >
                        {DISABILITY_TYPES.map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={
                              contact.disabilityType === option.id
                            }
                            onClick={() =>
                              updateContactFields({
                                disabilityType:
                                  contact.disabilityType === option.id
                                    ? ''
                                    : option.id,
                                disabilityOther:
                                  option.id === 'outra' &&
                                  contact.disabilityType !== 'outra'
                                    ? contact.disabilityOther || ''
                                    : '',
                              })
                            }
                            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                              contact.disabilityType === option.id
                                ? 'border-accent bg-accent-fill text-white'
                                : 'border-line bg-card text-muted hover:text-ink'
                            }`}
                          >
                            {option.label}
                          </button>
                        ))}
                      </div>
                      {contact.disabilityType === 'outra' && (
                        <input
                          type="text"
                          value={contact.disabilityOther || ''}
                          maxLength={80}
                          onChange={(e) =>
                            updateContact(
                              'disabilityOther',
                              e.target.value,
                            )
                          }
                          onBlur={(e) =>
                            updateContact(
                              'disabilityOther',
                              sanitizeDisabilityOther(e.target.value),
                            )
                          }
                          placeholder="Descreva sua deficiência"
                          aria-label="Descreva sua deficiência"
                          className="field-input mt-2"
                        />
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    LinkedIn
                  </label>
                  <input
                    type="text"
                    value={contact.linkedin}
                    onChange={(e) => updateContact('linkedin', e.target.value)}
                    placeholder="linkedin.com/in/seu-perfil"
                    className="field-input"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Portfólio / GitHub (opcional)
                  </label>
                  <input
                    type="text"
                    value={contact.portfolio}
                    onChange={(e) => updateContact('portfolio', e.target.value)}
                    placeholder="github.com/seu-usuario"
                    className="field-input"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Objetivo / Vaga desejada */}
          <section className="editorial-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl text-ink">Objetivo / Vaga desejada</h2>
              <button
                type="button"
                onClick={handleImproveObjective}
                disabled={improvingKey === 'objective'}
                className="btn-primary min-h-0 px-3 py-1.5 text-xs"
              >
                {improvingKey === 'objective' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Melhorar com IA{' '}
                <ElapsedTime active={improvingKey === 'objective'} />
              </button>
            </div>
            <span className="mt-1 block text-[11px] text-muted">
              Aparece no topo do currículo, antes do resumo.
            </span>
            <p className="mt-1 text-[11px] font-medium text-ink">
              Aqui vai o que você QUER: o cargo e a área que você está
              buscando. Não é o que você já fez — é o que você quer fazer.
            </p>
            <textarea
              rows={2}
              value={content.objective}
              onChange={(e) =>
                onUpdateResume((prev) => ({
                  ...prev,
                  content: { ...prev.content, objective: e.target.value },
                }))
              }
              placeholder="Ex.: Atuar como Auxiliar Administrativo"
              className="field-input mt-3 resize-y leading-relaxed"
            />
            <div className="mt-2.5">
              <LengthSelector
                label="objetivo"
                value={textLengthOf('objective')}
                onChange={(length) => setTextLength('objective', length)}
              />
            </div>
            <div className="mt-2">
              <FormatSelector
                label="objetivo"
                value={textFormatOf('objective')}
                onChange={(format) => setTextFormat('objective', format)}
              />
            </div>
            <FormatFallbackHint
              text={content.objective}
              format={textFormatOf('objective')}
            />
            <WordCount
              text={content.objective}
              length={textLengthOf('objective')}
            />
            <p className="mt-2 text-[11px] text-muted">
              Use as suas palavras: a IA só acrescenta experiências e
              habilidades ligadas ao que você declarou — nada de outra área,
              nada que suba o seu nível.
            </p>
          </section>

          {/* Resumo profissional */}
          <section className="editorial-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl text-ink">Resumo profissional</h2>
              <div className="flex flex-wrap items-center gap-2">
                {/* Expansão explícita: só aparece quando o resumo está
                    abaixo do mínimo do tamanho escolhido. Mostra antes
                    o que será acrescentado e só aplica se confirmar. */}
                {content.summary.trim() &&
                  countWords(content.summary) <
                    getTextLengthMeta(textLengthOf('summary')).minWords && (
                    <button
                      type="button"
                      onClick={handleExpandSummary}
                      className="btn-primary min-h-0 px-3 py-1.5 text-xs"
                      title="Ver o que o resumo pode ganhar com fatos do seu currículo — só aplica se você confirmar"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Expandir com meus dados
                    </button>
                  )}
                <button
                  type="button"
                  onClick={handleImproveSummary}
                  disabled={improvingKey === 'summary'}
                  className="btn-primary min-h-0 px-3 py-1.5 text-xs"
                >
                  {improvingKey === 'summary' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Melhorar com IA{' '}
                  <ElapsedTime active={improvingKey === 'summary'} />
                </button>
              </div>
            </div>
            <p className="mt-1 text-[11px] font-medium text-ink">
              Aqui vai o que você JÁ SABE FAZER: sua experiência e suas
              habilidades até hoje. Não é o que você quer — é o que você já
              fez.
            </p>
            <textarea
              rows={4}
              value={content.summary}
              onChange={(e) => {
                setExpandPreview(null);
                onUpdateResume((prev) => ({
                  ...prev,
                  content: { ...prev.content, summary: e.target.value },
                }));
              }}
              placeholder="Ex.: Profissional com 2 anos de experiência em atendimento ao cliente e organização de loja. Ágil, organizado e com facilidade para lidar com pessoas."
              className="field-input mt-3 resize-y leading-relaxed"
            />
            <div className="mt-2.5">
              <LengthSelector
                label="resumo"
                value={textLengthOf('summary')}
                onChange={(length) => setTextLength('summary', length)}
              />
            </div>
            <div className="mt-2">
              <FormatSelector
                label="resumo"
                value={textFormatOf('summary')}
                onChange={(format) => setTextFormat('summary', format)}
              />
            </div>
            <FormatFallbackHint
              text={content.summary}
              format={textFormatOf('summary')}
            />
            <WordCount
              text={content.summary}
              length={textLengthOf('summary')}
            />
            {/* Prévia da expansão explícita: o que será acrescentado,
                antes de aplicar. */}
            {expandPreview && (
              <div className="mt-3 rounded-field border border-accent/40 bg-accent/5 p-3">
                <p className="text-xs font-semibold text-ink">
                  O que será acrescentado:
                </p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs leading-relaxed text-ink">
                  {expandPreview.added.map((sentence, i) => (
                    <li key={i}>{sentence}</li>
                  ))}
                </ul>
                <p className="mt-2 text-[11px] text-muted">
                  Só fatos do seu currículo, ligados ao seu objetivo. Nada é
                  aplicado sem você confirmar.
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={applyExpandSummary}
                    className="btn-primary min-h-0 px-3 py-1.5 text-xs"
                  >
                    Aplicar expansão
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandPreview(null)}
                    className="btn-soft min-h-0 px-3 py-1.5 text-xs"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Experiências */}
          <section className="editorial-card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xl text-ink">Experiências profissionais</h2>
              <button
                type="button"
                onClick={addExperience}
                className="btn-secondary min-h-0 px-3 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar
              </button>
            </div>
            <div className="mt-2.5">
              <LengthSelector
                label="conquistas"
                value={textLengthOf('bullets')}
                onChange={(length) => setTextLength('bullets', length)}
              />
            </div>
            <div className="mt-2">
              <FormatSelector
                label="conquistas"
                value={textFormatOf('experiences')}
                onChange={(format) => setTextFormat('experiences', format)}
              />
            </div>

            <div className="mt-4 space-y-4">
              {content.experiences.length === 0 && (
                <p className="rounded-field border border-dashed border-line-strong p-4 text-center text-xs text-muted">
                  Nenhuma experiência adicionada ainda. Clique em “Adicionar” acima ou importe um PDF.
                </p>
              )}

              {content.experiences.map((exp, idx) => (
                <div
                  key={exp.id}
                  className="space-y-3 rounded-card-sm border border-line bg-track/20 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted">
                      Experiência #{idx + 1}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleImproveBullets(exp.id)}
                        disabled={improvingKey === exp.id}
                        className="btn-primary min-h-0 px-2.5 py-1 text-xs"
                      >
                        {improvingKey === exp.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        Melhorar conquistas{' '}
                        <ElapsedTime active={improvingKey === exp.id} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateResume((prev) => ({
                            ...prev,
                            content: {
                              ...prev.content,
                              experiences: prev.content.experiences.filter(
                                (item) => item.id !== exp.id,
                              ),
                            },
                          }))
                        }
                        className="rounded p-1.5 text-muted hover:bg-danger-soft hover:text-danger"
                        title="Remover experiência"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      value={exp.role}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            experiences: prev.content.experiences.map((item) =>
                              item.id === exp.id ? { ...item, role: e.target.value } : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Cargo"
                      className="field-input"
                    />
                    <input
                      type="text"
                      value={exp.company}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            experiences: prev.content.experiences.map((item) =>
                              item.id === exp.id ? { ...item, company: e.target.value } : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Empresa"
                      className="field-input"
                    />
                    <input
                      type="text"
                      value={exp.startDate}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            experiences: prev.content.experiences.map((item) =>
                              item.id === exp.id
                                ? { ...item, startDate: e.target.value }
                                : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Início (ex.: Mar/2023)"
                      className="field-input"
                    />
                    <input
                      type="text"
                      value={exp.endDate}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            experiences: prev.content.experiences.map((item) =>
                              item.id === exp.id
                                ? {
                                    ...item,
                                    endDate: e.target.value,
                                    current: /atual/i.test(e.target.value),
                                  }
                                : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Fim (ou Atual)"
                      className="field-input"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">
                      Localização (opcional)
                    </label>
                    <input
                      type="text"
                      value={exp.location}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            experiences: prev.content.experiences.map((item) =>
                              item.id === exp.id
                                ? {
                                    ...item,
                                    location: e.target.value,
                                    locationManual: true,
                                  }
                                : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Ex.: São Paulo, SP"
                      className="field-input"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">
                      Principais entregas e resultados (um tópico por linha)
                    </label>
                    <textarea
                      rows={4}
                      value={exp.bullets.join('\n')}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            experiences: prev.content.experiences.map((item) =>
                              item.id === exp.id
                                ? {
                                    ...item,
                                    bullets: e.target.value.split('\n'),
                                  }
                                : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Ex.: Atendimento a clientes e operação de caixa"
                      className="field-input resize-y text-xs leading-relaxed"
                    />
                    <WordCount
                      text={exp.bullets.join('\n')}
                      length={textLengthOf('bullets')}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Habilidades */}
          <section className="editorial-card p-5">
            <h2 className="text-xl text-ink">Habilidades e ferramentas</h2>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={handleSkillKeyDown}
                placeholder="Digite uma habilidade e pressione Enter (ex.: TypeScript, SQL)"
                className="field-input"
              />
              <button
                type="button"
                onClick={addSkillFromInput}
                className="btn-secondary shrink-0"
              >
                Incluir
              </button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {content.skills.map((skill) => (
                <span
                  key={skill}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-track/60 px-3 py-1 text-xs font-medium text-ink"
                >
                  {skill}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateResume((prev) => ({
                        ...prev,
                        content: {
                          ...prev.content,
                          skills: prev.content.skills.filter((s) => s !== skill),
                        },
                      }))
                    }
                    className="text-muted hover:text-danger"
                    aria-label={`Remover ${skill}`}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="mt-3">
              <FormatSelector
                label="habilidades"
                value={textFormatOf('skills')}
                onChange={(format) => setTextFormat('skills', format)}
              />
            </div>
          </section>

          {/* Formação, Idiomas & Certificações */}
          <section className="editorial-card space-y-5 p-5">
            <div>
              <div className="flex items-center justify-between">
                <h2 className="text-xl text-ink">Formação acadêmica</h2>
                <button
                  type="button"
                  onClick={addEducation}
                  className="btn-secondary min-h-0 px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar
                </button>
              </div>
              <div className="mt-2.5">
                <FormatSelector
                  label="formação"
                  value={textFormatOf('education')}
                  onChange={(format) => setTextFormat('education', format)}
                />
              </div>
              <div className="mt-3 space-y-2.5">
                {content.education.map((edu) => (
                  <div
                    key={edu.id}
                    className="grid grid-cols-1 gap-2 rounded-field border border-line p-3 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      value={edu.degree}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            education: prev.content.education.map((item) =>
                              item.id === edu.id ? { ...item, degree: e.target.value } : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Curso"
                      className="field-input sm:col-span-5"
                    />
                    <input
                      type="text"
                      value={edu.institution}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            education: prev.content.education.map((item) =>
                              item.id === edu.id
                                ? { ...item, institution: e.target.value }
                                : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Instituição"
                      className="field-input sm:col-span-4"
                    />
                    <div className="flex gap-1.5 sm:col-span-3">
                      <input
                        type="text"
                        value={edu.period}
                        onChange={(e) =>
                          onUpdateResume((prev) => ({
                            ...prev,
                            content: {
                              ...prev.content,
                              education: prev.content.education.map((item) =>
                                item.id === edu.id ? { ...item, period: e.target.value } : item,
                              ),
                            },
                          }))
                        }
                        placeholder="Período"
                        className="field-input"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateResume((prev) => ({
                            ...prev,
                            content: {
                              ...prev.content,
                              education: prev.content.education.filter((i) => i.id !== edu.id),
                            },
                          }))
                        }
                        className="rounded px-2 text-muted hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-line pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg text-ink">Idiomas</h3>
                <button
                  type="button"
                  onClick={addLanguage}
                  className="btn-secondary min-h-0 px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {content.languages.map((lang) => (
                  <div key={lang.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={lang.name}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            languages: prev.content.languages.map((item) =>
                              item.id === lang.id ? { ...item, name: e.target.value } : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Idioma"
                      className="field-input"
                    />
                    <input
                      type="text"
                      value={lang.level}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            languages: prev.content.languages.map((item) =>
                              item.id === lang.id ? { ...item, level: e.target.value } : item,
                            ),
                          },
                        }))
                      }
                      placeholder="Nível (ex.: Avançado C1)"
                      className="field-input"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            languages: prev.content.languages.filter((i) => i.id !== lang.id),
                          },
                        }))
                      }
                      className="rounded p-2 text-muted hover:text-danger"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-line pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg text-ink">Projetos e certificações</h3>
                <button
                  type="button"
                  onClick={addCertification}
                  className="btn-secondary min-h-0 px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar
                </button>
              </div>
              <div className="mt-3 space-y-2">
                {content.certifications.map((cert) => (
                  <div
                    key={cert.id}
                    className="grid grid-cols-1 gap-2 rounded-field border border-line p-3 sm:grid-cols-12"
                  >
                    <input
                      type="text"
                      value={cert.title}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            certifications: prev.content.certifications.map((i) =>
                              i.id === cert.id ? { ...i, title: e.target.value } : i,
                            ),
                          },
                        }))
                      }
                      placeholder="Título"
                      className="field-input sm:col-span-5"
                    />
                    <input
                      type="text"
                      value={cert.issuer}
                      onChange={(e) =>
                        onUpdateResume((prev) => ({
                          ...prev,
                          content: {
                            ...prev.content,
                            certifications: prev.content.certifications.map((i) =>
                              i.id === cert.id ? { ...i, issuer: e.target.value } : i,
                            ),
                          },
                        }))
                      }
                      placeholder="Emissor"
                      className="field-input sm:col-span-4"
                    />
                    <div className="flex gap-1.5 sm:col-span-3">
                      <input
                        type="text"
                        value={cert.year}
                        onChange={(e) =>
                          onUpdateResume((prev) => ({
                            ...prev,
                            content: {
                              ...prev.content,
                              certifications: prev.content.certifications.map((i) =>
                                i.id === cert.id ? { ...i, year: e.target.value } : i,
                              ),
                            },
                          }))
                        }
                        placeholder="Ano"
                        className="field-input"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateResume((prev) => ({
                            ...prev,
                            content: {
                              ...prev.content,
                              certifications: prev.content.certifications.filter(
                                (i) => i.id !== cert.id,
                              ),
                            },
                          }))
                        }
                        className="rounded px-2 text-muted hover:text-danger"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Ordem das seções */}
          <section className="editorial-card p-5">
            <h3 className="text-lg text-ink">Ordem das seções no PDF</h3>
            <div className="mt-3 space-y-1.5">
              {content.sectionOrder.map((key, idx) => (
                <div
                  key={key}
                  className="flex items-center justify-between rounded-field border border-line px-3 py-2 text-sm"
                >
                  <span className="text-ink">{SECTION_LABELS[key]}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(key, -1)}
                      className="rounded p-1 text-muted hover:bg-track hover:text-ink disabled:opacity-35"
                      aria-label={`Subir ${SECTION_LABELS[key]}`}
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === content.sectionOrder.length - 1}
                      onClick={() => moveSection(key, 1)}
                      className="rounded p-1 text-muted hover:bg-track hover:text-ink disabled:opacity-35"
                      aria-label={`Descer ${SECTION_LABELS[key]}`}
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Aplicar também ao final do editor (no celular o topo fica
              longe depois de rolar por todas as seções). */}
          <button
            type="button"
            id="btn-aplicar-curriculo-fim"
            onClick={handleApply}
            className="btn-primary w-full"
          >
            <Check className="h-4 w-4" />
            Aplicar alterações no currículo
          </button>
            </>
          )}
        </div>

        {/* Coluna Direita — Nota ATS & Prévia do PDF */}
        <div className="space-y-4 lg:sticky lg:top-20 lg:col-span-6">
          <div className="no-print flex rounded-field border border-line bg-track p-1">
            <button
              type="button"
              onClick={() => setRightTab('analysis')}
              className={`flex flex-1 items-center justify-center gap-2 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors ${
                rightTab === 'analysis'
                  ? 'bg-card text-ink shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Sparkles className="h-4 w-4 text-accent" />
              Nota & Dicas ATS
            </button>
            <button
              type="button"
              onClick={() => setRightTab('preview')}
              className={`flex flex-1 items-center justify-center gap-2 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors ${
                rightTab === 'preview'
                  ? 'bg-card text-ink shadow-xs'
                  : 'text-muted hover:text-ink'
              }`}
            >
              <Eye className="h-4 w-4 text-accent" />
              Prévia do PDF
            </button>
          </div>

          {rightTab === 'analysis' && (
            <div className="no-print editorial-card space-y-5 p-6">
              {!analysis ? (
                <div className="py-6 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent-strong">
                    <Sparkles className="h-6 w-6" />
                  </div>
                  <h2 className="mt-3 text-xl text-ink">
                    Avalie seu currículo antes de enviar
                  </h2>
                  <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
                    Analisamos clareza, estrutura e palavras-chave para mostrar onde sua nota pode subir.
                  </p>
                  <button
                    type="button"
                    onClick={handleAnalyze}
                    disabled={analyzing}
                    className="btn-primary mt-4"
                  >
                    {analyzing
                      ? `Analisando…${
                          analyzeElapsed > 0
                            ? ` · ${formatElapsedSeconds(analyzeElapsed)}`
                            : ''
                        }`
                      : 'Calcular nota do currículo'}
                  </button>
                  {analyzing && (
                    <p className="mt-2 text-xs text-muted">{AI_SLOW_HINT}</p>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xl text-ink">Diagnóstico do currículo</h2>
                    <button
                      type="button"
                      onClick={onOpenAiConfig}
                      className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted hover:border-accent hover:text-ink"
                    >
                      {analysis.engine === 'gemini'
                        ? `Motor: Gemini (${analysis.model})`
                        : 'Modo Local · Conectar Gemini (chave grátis)'}
                    </button>
                  </div>

                  {analysisStale && (
                    <div className="flex items-start gap-2 rounded-card border border-amber-300 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <p>
                        Você editou o currículo depois desta análise — a nota
                        e as dicas são da versão anterior.{' '}
                        <button
                          type="button"
                          onClick={handleAnalyze}
                          disabled={analyzing}
                          className="font-semibold underline"
                        >
                          Calcular nota de novo
                        </button>
                      </p>
                    </div>
                  )}

                  <ScoreRing
                    score={analysis.overallScore}
                    subScores={analysis.subScores}
                  />

                  <p className="rounded-field border border-line bg-track/40 p-3.5 text-sm text-ink">
                    {analysis.summaryFeedback}
                  </p>

                  {analysis.strengths.length > 0 && (
                    <div>
                      <h3 className="text-base text-ink">Pontos fortes</h3>
                      <ul className="mt-2 space-y-1.5">
                        {analysis.strengths.map((item, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-xs leading-relaxed text-ink"
                          >
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {analysis.suggestions.length > 0 && (
                    <div>
                      <h3 className="text-base text-ink">O que vale melhorar</h3>
                      <div className="mt-2 space-y-2.5">
                        {analysis.suggestions.map((sug) => (
                          <div
                            key={sug.id}
                            className="rounded-card-sm border border-line p-3.5"
                          >
                            <div className="text-sm font-medium text-ink">
                              {sug.title}
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-muted">
                              {sug.reason}
                            </p>
                            <div className="mt-2 text-xs font-medium text-accent-strong">
                              → {sug.actionText}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div
            id="resume-preview-paper"
            className={rightTab === 'preview' ? 'block' : 'hidden print:block'}
          >
            <ResumePreview
              contact={contact}
              content={content}
              template={resume.template}
              accent={resume.accent}
              applyNonce={previewNonce}
              onChangeTemplate={(template: TemplateId) =>
                onUpdateResume((prev) => ({ ...prev, template }))
              }
              onChangeAccent={(accent: AccentPresetId) =>
                onUpdateResume((prev) => ({ ...prev, accent }))
              }
              onToggleIncludeExperiences={(include) =>
                onUpdateResume((prev) => ({
                  ...prev,
                  content: { ...prev.content, includeExperiences: include },
                }))
              }
              onNotify={onNotify}
              fileNameBase={contact.fullName || 'meu-curriculo'}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
