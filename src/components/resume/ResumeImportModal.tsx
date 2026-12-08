import { ChangeEvent, useState } from 'react';
import { FileText, Loader2, Sparkles, Upload, X } from 'lucide-react';
import { AiSettings, ContactInfo, ResumeContent } from '@shared/types';
import { parseResumeText } from '../../services/api';
import { extractTextFromPdfFile } from '../../utils/pdfExtract';

interface ResumeImportModalProps {
  open: boolean;
  initialMode?: 'pdf' | 'paste';
  aiSettings: AiSettings;
  onClose: () => void;
  onImported: (result: {
    contact: Partial<ContactInfo>;
    content: ResumeContent;
    engine: 'gemini' | 'local';
  }) => void;
  onUseSample: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function ResumeImportModal({
  open,
  initialMode = 'pdf',
  aiSettings,
  onClose,
  onImported,
  onUseSample,
  onNotify,
}: ResumeImportModalProps) {
  const [tab, setTab] = useState<'pdf' | 'paste'>(initialMode);
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
              Enviar currículo
            </h2>
            <p className="mt-1 text-sm text-muted">
              Lemos seu nome, contato, experiências e habilidades direto do arquivo — sem pedir cadastro.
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
                    : 'Toque para selecionar seu currículo em PDF'}
              </span>
              <span className="mt-1 text-xs text-muted">
                Assim que você enviar, já vamos direto para escolher a vaga. (Máx. 10 MB)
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
                    Lendo...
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
      </div>
    </div>
  );
}
