import { ChangeEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Linkedin,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  AiSettings,
  ContactInfo,
  DEFAULT_SECTION_ORDER,
  ResumeContent,
} from '@shared/types';
import { AI_SLOW_HINT } from '@shared/elapsedTime';
import {
  mergeLinkedInIntoResume,
  type LinkedInMergeReport,
} from '@shared/linkedinMerge';
import { parseResumeText } from '../../services/api';
import { extractTextFromPdfFile } from '../../utils/pdfExtract';
import { ElapsedTime } from '../ui/ElapsedTime';

type ImportTab = 'pdf' | 'paste' | 'linkedin';

const EMPTY_CONTENT: ResumeContent = {
  objective: '',
  summary: '',
  experiences: [],
  education: [],
  skills: [],
  languages: [],
  certifications: [],
  sectionOrder: [...DEFAULT_SECTION_ORDER],
};

const EMPTY_CONTACT: ContactInfo = {
  fullName: '',
  headline: '',
  email: '',
  phone: '',
  location: '',
  linkedin: '',
  portfolio: '',
};

interface ResumeImportModalProps {
  open: boolean;
  initialMode?: ImportTab;
  aiSettings: AiSettings;
  /** Currículo atual — a importação do LinkedIn MESCLA com ele, nunca substitui. */
  currentContact?: ContactInfo;
  currentContent?: ResumeContent;
  onClose: () => void;
  onImported: (result: {
    contact: Partial<ContactInfo>;
    content: ResumeContent;
    engine: 'gemini' | 'local';
  }) => void;
  onMerged?: (result: {
    contact: ContactInfo;
    content: ResumeContent;
    report: LinkedInMergeReport;
  }) => void;
  onUseSample: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ResumeImportModal({
  open,
  initialMode = 'pdf',
  aiSettings,
  currentContact,
  currentContent,
  onClose,
  onImported,
  onMerged,
  onUseSample,
  onNotify,
}: ResumeImportModalProps) {
  const [tab, setTab] = useState<ImportTab>(initialMode);
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Etapa atual da análise do LinkedIn — a mescla prioriza fazer
  // direito em vez de ser instantânea, e o usuário vê em que passo está.
  const [mergingStage, setMergingStage] = useState<string | null>(null);
  const [linkedinResult, setLinkedinResult] =
    useState<LinkedInMergeReport | null>(null);

  // A aba certa abre conforme o botão que abriu o modal (PDF, texto ou
  // LinkedIn) — sem isso, reabrir o modal manteria a aba da última vez.
  useEffect(() => {
    if (open) {
      setTab(initialMode);
      setLinkedinResult(null);
      setErrorMsg(null);
      setMergingStage(null);
    }
  }, [open, initialMode]);

  if (!open) return null;

  const processAndFinish = async (textToParse: string) => {
    setErrorMsg(null);
    setProcessing(true);
    try {
      const parsed = await parseResumeText(textToParse, aiSettings);
      onImported({
        contact: parsed.contact,
        content: parsed.content,
        engine: parsed.engine,
      });
      if (parsed.notice) onNotify('info', parsed.notice);
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao ler e organizar currículo.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setProcessing(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setProcessing(true);
    setFileName(file.name);
    try {
      const text = await extractTextFromPdfFile(file);
      setRawText(text);
      await processAndFinish(text);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao ler o PDF.';
      setErrorMsg(msg);
      onNotify('error', msg);
      setProcessing(false);
    }
  };

  const handleOrganizePaste = async () => {
    if (rawText.trim().length < 30) {
      setErrorMsg('Cole o texto completo do seu currículo para continuar.');
      return;
    }
    await processAndFinish(rawText);
  };

  const handleLinkedInFileChange = async (
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setLinkedinResult(null);
    setProcessing(true);
    setFileName(file.name);
    const showStage = async (label: string, ms = 800) => {
      setMergingStage(label);
      await new Promise((resolve) => setTimeout(resolve, ms));
    };
    try {
      setMergingStage('Lendo o PDF do LinkedIn…');
      const text = await extractTextFromPdfFile(file);
      const parsed = await parseResumeText(text, aiSettings);
      // Análise em várias passadas, com o passo visível: cada empresa
      // do perfil é identificada e comparada com o currículo atual
      // antes de completar o que faltava.
      await showStage('Identificando as empresas do seu perfil…');
      await showStage('Comparando com o seu currículo…');
      const merged = mergeLinkedInIntoResume(
        currentContent ?? EMPTY_CONTENT,
        currentContact ?? EMPTY_CONTACT,
        parsed.content,
        parsed.contact,
      );
      await showStage('Completando o que faltava…', 600);
      setLinkedinResult(merged.report);
      onMerged?.({
        contact: merged.contact,
        content: merged.content,
        report: merged.report,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Falha ao ler o PDF do LinkedIn.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setProcessing(false);
      setMergingStage(null);
    }
  };

  const report = linkedinResult;
  const nothingNew =
    report &&
    report.addedExperiences.length === 0 &&
    report.mergedIntoExperiences.length === 0 &&
    report.addedSkills.length === 0 &&
    report.addedEducation.length === 0 &&
    report.addedLanguages.length === 0 &&
    report.addedCertifications.length === 0 &&
    report.filledContact.length === 0 &&
    !report.filledSummary &&
    !report.filledObjective;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
    >
      <div className="editorial-card max-h-[92vh] w-full max-w-xl overflow-y-auto p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="import-modal-title" className="text-2xl text-ink">
              {tab === 'linkedin' ? 'Importar do LinkedIn' : 'Enviar currículo'}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {tab === 'linkedin'
                ? 'Usamos o PDF do seu perfil para completar o currículo — sem inventar nada e sem duplicar o que já existe.'
                : 'Lemos seu nome, contato, experiências e habilidades direto do arquivo — sem pedir cadastro.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost -mr-2 -mt-2 h-9 w-9 p-0"
            aria-label="Fechar janela"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {report ? (
          <div className="mt-5 space-y-4">
            <div className="flex items-start gap-2.5 rounded-card border border-accent-border bg-accent-soft px-4 py-3 text-sm text-accent-strong">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                {nothingNew
                  ? 'Nada de novo: seu currículo já tinha tudo que o LinkedIn trouxe. Nada foi duplicado.'
                  : 'Pronto! Seu currículo foi completado com os dados do LinkedIn.'}
              </p>
            </div>

            {!nothingNew && (
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  O que foi adicionado ou preenchido
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm text-muted">
                  {report.addedExperiences.map((item) => (
                    <li key={`exp-${item}`} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>
                        Experiência nova: <strong className="text-ink">{item}</strong>
                      </span>
                    </li>
                  ))}
                  {report.mergedIntoExperiences.map((item) => (
                    <li key={`merged-${item}`} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>
                        Completada: <strong className="text-ink">{item}</strong>
                        {report.addedBullets > 0 &&
                          ` (+${report.addedBullets} ${report.addedBullets === 1 ? 'item' : 'itens'})`}
                      </span>
                    </li>
                  ))}
                  {report.addedSkills.length > 0 && (
                    <li className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>
                        Habilidades: <strong className="text-ink">{report.addedSkills.join(', ')}</strong>
                      </span>
                    </li>
                  )}
                  {report.addedEducation.map((item) => (
                    <li key={`edu-${item}`} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>
                        Formação: <strong className="text-ink">{item}</strong>
                      </span>
                    </li>
                  ))}
                  {report.addedLanguages.length > 0 && (
                    <li className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>
                        Idiomas: <strong className="text-ink">{report.addedLanguages.join(', ')}</strong>
                      </span>
                    </li>
                  )}
                  {report.addedCertifications.length > 0 && (
                    <li className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>
                        Certificações: <strong className="text-ink">{report.addedCertifications.join(', ')}</strong>
                      </span>
                    </li>
                  )}
                  {report.filledContact.length > 0 && (
                    <li className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>
                        Contato preenchido: <strong className="text-ink">{report.filledContact.join(', ')}</strong>
                      </span>
                    </li>
                  )}
                  {report.filledSummary && (
                    <li className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>Resumo profissional preenchido com o do LinkedIn.</span>
                    </li>
                  )}
                  {report.filledObjective && (
                    <li className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>Objetivo preenchido com o do LinkedIn.</span>
                    </li>
                  )}
                </ul>
              </div>
            )}

            {report.gaps.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  O que ainda falta completar
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm text-muted">
                  {report.gaps.map((gap) => (
                    <li key={gap} className="flex gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>{gap}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted">
                  Você pode completar esses pontos editando o currículo na
                  tela anterior — nada aqui foi inventado para preencher.
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => setLinkedinResult(null)}
                className="btn-ghost"
              >
                Importar outro PDF
              </button>
              <button type="button" onClick={onClose} className="btn-primary">
                Ver currículo atualizado
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Abas de escolha */}
            <div className="mt-5 flex flex-wrap gap-2 rounded-field bg-track p-1.5">
              <button
                type="button"
                onClick={() => setTab('pdf')}
                className={`flex-1 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors ${
                  tab === 'pdf'
                    ? 'bg-card text-ink shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Enviar PDF
              </button>
              <button
                type="button"
                onClick={() => setTab('paste')}
                className={`flex-1 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors ${
                  tab === 'paste'
                    ? 'bg-card text-ink shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Colar texto
              </button>
              <button
                type="button"
                onClick={() => setTab('linkedin')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-[8px] px-3 py-2 text-sm font-medium transition-colors ${
                  tab === 'linkedin'
                    ? 'bg-card text-ink shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <Linkedin className="h-4 w-4" />
                LinkedIn
              </button>
              <button
                type="button"
                onClick={() => {
                  onUseSample();
                  onClose();
                }}
                className="rounded-[8px] px-3 py-2 text-sm font-medium text-accent-strong hover:bg-accent-soft"
              >
                Exemplo pronto
              </button>
            </div>

            {tab === 'pdf' && (
              <div className="mt-4">
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-card-sm border-2 border-dashed border-line-strong bg-track/30 px-6 py-10 text-center transition-colors hover:border-accent hover:bg-accent-soft/25">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent-strong">
                    {processing ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : (
                      <Upload className="h-6 w-6" />
                    )}
                  </div>
                  <span className="mt-3 text-sm font-medium text-ink">
                    {processing
                      ? `Lendo "${fileName}" e extraindo seus dados...`
                      : fileName
                        ? `Arquivo selecionado: ${fileName}`
                        : 'Toque para selecionar seu currículo em PDF'}{' '}
                    <ElapsedTime active={processing} />
                  </span>
                  <span className="mt-1 text-xs text-muted">
                    {processing
                      ? AI_SLOW_HINT
                      : 'Assim que você enviar, já vamos direto para escolher a vaga. (Máx. 10 MB)'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    disabled={processing}
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
              </div>
            )}

            {tab === 'paste' && (
              <div className="mt-4">
                <label
                  htmlFor="raw-resume-textarea"
                  className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-ink"
                >
                  <FileText className="h-4 w-4 text-accent" />
                  Cole o texto do seu currículo ou LinkedIn
                </label>
                <textarea
                  id="raw-resume-textarea"
                  rows={8}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Cole aqui o texto completo do seu currículo..."
                  className="field-input resize-y font-sans text-xs leading-relaxed"
                />
                {processing && (
                  <p className="mt-1.5 text-xs text-muted">{AI_SLOW_HINT}</p>
                )}
              </div>
            )}

            {tab === 'linkedin' && (
              <div className="mt-4 space-y-4">
                <div className="rounded-card border border-line bg-track/30 px-4 py-3 text-sm leading-relaxed text-muted">
                  <p>
                    <strong className="text-ink">Como funciona:</strong> o
                    LinkedIn não permite que aplicativos puxem seu histórico
                    direto — por isso usamos o PDF que você mesmo exporta do
                    seu perfil. Nada é inventado: só entra no currículo o
                    que está no seu perfil, e cada empresa continua
                    separada, com seus próprios tópicos.
                  </p>
                  <ol className="mt-2 list-decimal space-y-1 pl-5">
                    <li>Abra o LinkedIn no navegador e vá até o seu perfil.</li>
                    <li>
                      Toque em <strong className="text-ink">Mais</strong>{' '}
                      (abaixo da sua foto) e depois em{' '}
                      <strong className="text-ink">Salvar como PDF</strong>.
                    </li>
                    <li>Volte aqui e envie o PDF gerado abaixo.</li>
                  </ol>
                </div>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-card-sm border-2 border-dashed border-line-strong bg-track/30 px-6 py-10 text-center transition-colors hover:border-accent hover:bg-accent-soft/25">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent-strong">
                    {processing ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : (
                      <Linkedin className="h-6 w-6" />
                    )}
                  </div>
                  <span className="mt-3 text-sm font-medium text-ink">
                    {processing
                      ? (mergingStage ?? `Lendo "${fileName}"...`)
                      : fileName
                        ? `Arquivo selecionado: ${fileName}`
                        : 'Toque para enviar o PDF do seu perfil do LinkedIn'}{' '}
                    <ElapsedTime active={processing} />
                  </span>
                  <span className="mt-1 text-xs text-muted">
                    {processing
                      ? AI_SLOW_HINT
                      : 'A análise leva alguns segundos: cada empresa é identificada e comparada com o seu currículo antes de completar o que faltava. (Máx. 10 MB)'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    disabled={processing}
                    onChange={handleLinkedInFileChange}
                    className="sr-only"
                  />
                </label>
              </div>
            )}

            {errorMsg && (
              <p className="mt-3 rounded-field bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
                {errorMsg}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <span className="text-xs text-muted">
                {aiSettings.apiKey.trim()
                  ? 'Leitura inteligente via Gemini'
                  : 'Leitura automática no navegador'}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} className="btn-ghost">
                  Cancelar
                </button>
                {tab === 'paste' && (
                  <button
                    type="button"
                    onClick={handleOrganizePaste}
                    disabled={processing || rawText.trim().length < 30}
                    className="btn-primary"
                  >
                    {processing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Lendo... <ElapsedTime active={processing} />
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        Ler currículo e escolher vaga
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
