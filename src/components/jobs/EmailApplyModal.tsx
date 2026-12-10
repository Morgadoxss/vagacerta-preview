import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Loader2,
  Mail,
  Send,
  X,
} from 'lucide-react';
import type {
  AdaptedResumeResult,
  AiSettings,
  ExternalJob,
  ResumeDocument,
} from '@shared/types';
import {
  buildEmailSubject,
  buildMailtoLink,
  extractApplicationEmail,
  isValidEmail,
} from '@shared/emailApply';
import { clientGenerateLetter } from '../../services/clientEngine';
import { downloadResumePdfFromPaper } from '../../utils/downloadResumePdf';
import { ResumePreview } from '../resume/ResumePreview';

interface EmailApplyModalProps {
  job: ExternalJob;
  /** Versão adaptada para a vaga, quando existe — senão usa o currículo base. */
  adaptedResume?: AdaptedResumeResult | null;
  resume: ResumeDocument;
  aiSettings: AiSettings;
  onClose: () => void;
  onApplied: (job: ExternalJob, email: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function EmailApplyModal({
  job,
  adaptedResume,
  resume,
  aiSettings,
  onClose,
  onApplied,
  onNotify,
}: EmailApplyModalProps) {
  const userName = resume.contact.fullName.trim();
  const [to, setTo] = useState(() =>
    extractApplicationEmail(`${job.title}\n${job.description}`),
  );
  const [subject, setSubject] = useState(() =>
    buildEmailSubject(job.title, userName),
  );
  const [body, setBody] = useState('');
  const [preparing, setPreparing] = useState(true);
  const [prepareError, setPrepareError] = useState('');
  const [mailtoOpened, setMailtoOpened] = useState(false);
  const startedRef = useRef(false);
  // Papel escondido da prévia: o PDF deste modal sai do mesmo papel
  // da prévia (downloadResumePdfFromPaper), não do desenho jsPDF
  // antigo. O papel fica fora da tela, mas montado — sem ele não há
  // o que rasterizar.
  const printPaperHostRef = useRef<HTMLDivElement>(null);

  const content = adaptedResume?.tailoredContent ?? resume.content;
  const pdfLabel = adaptedResume
    ? 'Baixar PDF adaptado'
    : 'Baixar PDF do currículo';

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    (async () => {
      try {
        const letter = await clientGenerateLetter(
          content,
          {
            title: job.title,
            company: job.company,
            description: job.description,
            language: 'pt-BR',
          },
          'profissional',
          aiSettings,
        );
        const signed = letter.body
          .replaceAll('[Seu Nome]', userName || 'Candidato(a)')
          .trim();
        const contactLine = [
          resume.contact.email.trim(),
          resume.contact.phone.trim(),
        ]
          .filter(Boolean)
          .join(' · ');
        setBody(
          contactLine && !signed.includes(contactLine)
            ? `${signed}\n\n${userName}${contactLine ? `\n${contactLine}` : ''}`
            : signed,
        );
      } catch (err) {
        setPrepareError(
          err instanceof Error
            ? err.message
            : 'Não foi possível escrever a carta agora.',
        );
      } finally {
        setPreparing(false);
      }
    })();
    // Só na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Baixar PDF" baixa o arquivo direto (downloadResumePdfFromPaper):
  // o PDF baixado é o mesmo papel da prévia, igual ao da página Currículo.
  const handleDownloadPdf = async () => {
    const paper =
      printPaperHostRef.current?.querySelector<HTMLElement>('#printable-document');
    if (!paper) {
      onNotify('error', 'Não foi possível gerar o PDF. Tente de novo.');
      return;
    }
    try {
      await downloadResumePdfFromPaper(
        paper,
        adaptedResume ? `curriculo-${job.title}` : 'curriculo',
      );
      onNotify(
        'success',
        'PDF salvo na pasta Downloads! Anexe-o no e-mail antes de enviar.',
      );
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Não foi possível gerar o PDF.',
      );
    }
  };

  const handleOpenMail = () => {
    if (!isValidEmail(to)) {
      onNotify(
        'error',
        'Informe um e-mail válido do recrutador para abrir o aplicativo de e-mail.',
      );
      return;
    }
    window.location.href = buildMailtoLink(to, subject, body);
    setMailtoOpened(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-apply-title"
    >
      <div className="editorial-card max-h-[92vh] w-full max-w-xl overflow-y-auto p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="email-apply-title" className="text-2xl text-ink">
              Candidatar por e-mail
            </h2>
            <p className="mt-1 text-sm text-muted">
              {job.title} · {job.company}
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

        {preparing ? (
          <div className="mt-8 flex flex-col items-center py-8 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-accent" />
            <p className="mt-4 text-sm font-medium text-ink" aria-live="polite">
              Escrevendo sua carta para essa vaga…
            </p>
            <p className="mt-1 max-w-sm text-xs text-muted">
              A carta usa o seu currículo real e os requisitos da vaga — sem
              inventar nada.
            </p>
          </div>
        ) : prepareError ? (
          <div className="mt-5 space-y-3">
            <p className="rounded-field bg-danger-soft px-3.5 py-2.5 text-xs text-danger">
              {prepareError}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary"
            >
              Fechar
            </button>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="email-apply-to"
                className="mb-1 block text-xs font-medium text-muted"
              >
                E-mail do recrutador
              </label>
              <input
                id="email-apply-to"
                type="email"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="Ex.: recrutamento@empresa.com.br"
                className="field-input"
              />
              <p className="mt-1 text-[11px] text-muted">
                {extractApplicationEmail(`${job.title}\n${job.description}`)
                  ? 'Encontramos esse e-mail na descrição da vaga — confira se está certo.'
                  : 'A vaga não informa e-mail de candidatura: cole aqui o e-mail do recrutador (geralmente está no final da descrição ou no site da empresa).'}
              </p>
            </div>

            <div>
              <label
                htmlFor="email-apply-subject"
                className="mb-1 block text-xs font-medium text-muted"
              >
                Assunto
              </label>
              <input
                id="email-apply-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="field-input"
              />
            </div>

            <div>
              <label
                htmlFor="email-apply-body"
                className="mb-1 block text-xs font-medium text-muted"
              >
                Mensagem (você pode editar)
              </label>
              <textarea
                id="email-apply-body"
                rows={8}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="field-input resize-y text-sm leading-relaxed"
              />
            </div>

            <div className="rounded-card border border-warn/40 bg-warn-soft/50 px-4 py-3 text-xs leading-relaxed text-ink">
              O e-mail abre no aplicativo do seu celular ou computador, já
              com tudo preenchido. O PDF <strong>não vai anexado
              automaticamente</strong> — baixe o PDF abaixo e anexe antes de
              enviar.
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="btn-secondary flex-1"
              >
                <Download className="h-4 w-4" />
                {pdfLabel}
              </button>
              <button
                type="button"
                onClick={handleOpenMail}
                disabled={!isValidEmail(to) || !body.trim()}
                className="btn-primary flex-1"
              >
                <Mail className="h-4 w-4" />
                Abrir aplicativo de e-mail
              </button>
            </div>

            {mailtoOpened && (
              <button
                type="button"
                onClick={() => onApplied(job, to.trim())}
                className="btn-soft w-full"
              >
                <CheckCircle2 className="h-4 w-4" />
                Já enviei — registrar em Candidaturas
              </button>
            )}
            {!mailtoOpened && (
              <p className="flex items-start gap-1.5 text-[11px] text-muted">
                <Send className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Depois de abrir o aplicativo e enviar o e-mail (com o PDF
                anexado), volte aqui e toque em “Já enviei” para registrar a
                candidatura.
              </p>
            )}
          </div>
        )}
      </div>
      {/* Papel A4 escondido: o PDF deste modal é impresso dele (o mesmo
          HTML da prévia da página Currículo). Fica fora da tela e sem
          altura — só existe para a impressão. visibility:hidden esconde
          também a barra fixa "Baixar PDF" da prévia (elemento fixed
          ignora o deslocamento do ancestral). */}
      <div
        ref={printPaperHostRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-10000px',
          top: 0,
          width: '210mm',
          height: 0,
          overflow: 'hidden',
          visibility: 'hidden',
          pointerEvents: 'none',
        }}
      >
        <ResumePreview
          contact={resume.contact}
          content={content}
          template={adaptedResume?.template ?? resume.template}
          accent={adaptedResume?.accent ?? resume.accent}
          onChangeTemplate={() => {}}
        />
      </div>
    </div>
  );
}
