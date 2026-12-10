import { CSSProperties, useEffect, useState } from 'react';
import { Copy, Download, Loader2, Mail, Sparkles, Trash2 } from 'lucide-react';
import {
  AdaptedResumeResult,
  AiSettings,
  ContactInfo,
  CoverLetter,
  JobInput,
} from '@shared/types';
import { AI_SLOW_HINT } from '@shared/elapsedTime';
import { generateCoverLetter } from '../services/api';
import { SectionHelpButton } from '../components/ui/HelpModal';
import { ElapsedTime } from '../components/ui/ElapsedTime';
import { downloadCoverLetterPdf } from '../utils/pdfExport';

interface LettersPageProps {
  contact: ContactInfo;
  resumeContent: AdaptedResumeResult['tailoredContent'];
  hasResumeContent: boolean;
  adaptedResumes: AdaptedResumeResult[];
  prefillAdaptedId: string | null;
  coverLetters: CoverLetter[];
  aiSettings: AiSettings;
  onAddLetter: (letter: CoverLetter) => void;
  onUpdateLetter: (id: string, patch: Partial<CoverLetter>) => void;
  onRemoveLetter: (id: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function LettersPage({
  contact,
  resumeContent,
  hasResumeContent,
  adaptedResumes,
  prefillAdaptedId,
  coverLetters,
  aiSettings,
  onAddLetter,
  onUpdateLetter,
  onRemoveLetter,
  onNotify,
}: LettersPageProps) {
  const [selectedAdaptedId, setSelectedAdaptedId] = useState<string>(
    prefillAdaptedId || adaptedResumes[0]?.id || '',
  );
  const [jobTitle, setJobTitle] = useState('');
  const [company, setCompany] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState<JobInput['language']>('pt-BR');
  const [tone, setTone] = useState<CoverLetter['tone']>('profissional');
  const [activeLetterId, setActiveLetterId] = useState<string | null>(
    coverLetters[0]?.id ?? null,
  );
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (prefillAdaptedId) {
      setSelectedAdaptedId(prefillAdaptedId);
    }
  }, [prefillAdaptedId]);

  useEffect(() => {
    const found = adaptedResumes.find((a) => a.id === selectedAdaptedId);
    if (found) {
      setJobTitle(found.job.title);
      setCompany(found.job.company);
      setDescription(found.job.description);
      setLanguage(found.job.language);
    }
  }, [selectedAdaptedId, adaptedResumes]);

  const activeLetter =
    coverLetters.find((l) => l.id === activeLetterId) ?? coverLetters[0] ?? null;

  const handleGenerate = async () => {
    if (!hasResumeContent) {
      onNotify('error', 'Importe ou preencha seu currículo base primeiro.');
      return;
    }
    if (!jobTitle.trim()) {
      onNotify('error', 'Informe o cargo da vaga para gerar a carta.');
      return;
    }

    setGenerating(true);
    try {
      const sourceAdapted = adaptedResumes.find((a) => a.id === selectedAdaptedId);
      const baseContent = sourceAdapted?.tailoredContent ?? resumeContent;

      const res = await generateCoverLetter(
        baseContent,
        {
          title: jobTitle.trim(),
          company: company.trim() || 'sua empresa',
          description,
          language,
        },
        tone,
        aiSettings,
      );

      const personalizedBody = contact.fullName.trim()
        ? res.body.replace(/\[Seu Nome\]/gi, contact.fullName.trim())
        : res.body;

      const created: CoverLetter = {
        ...res,
        body: personalizedBody,
        adaptedId: selectedAdaptedId || undefined,
        id: `letter-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      onAddLetter(created);
      setActiveLetterId(created.id);
      onNotify('success', 'Carta de apresentação gerada!');
      if (res.notice) onNotify('info', res.notice);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Erro ao gerar carta.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!activeLetter) return;
    try {
      await navigator.clipboard.writeText(
        `Assunto: ${activeLetter.subject}\n\n${activeLetter.body}`,
      );
      onNotify('success', 'Carta copiada para a área de transferência.');
    } catch {
      onNotify('error', 'Não foi possível copiar a carta.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl text-ink sm:text-3xl">Cartas de Apresentação</h1>
            <SectionHelpButton section="cartas" />
          </div>
          <p className="mt-1 text-sm text-muted">
            Gere mensagens diretas e autênticas conectando suas entregas reais aos desafios da vaga.
          </p>
        </div>

        {coverLetters.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {coverLetters.slice(0, 4).map((letter, idx) => (
              <button
                key={letter.id}
                type="button"
                onClick={() => setActiveLetterId(letter.id)}
                className={`stagger-in rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeLetter?.id === letter.id
                    ? 'border-accent bg-accent-soft text-accent-strong'
                    : 'border-line bg-card text-muted hover:text-ink'
                }`}
                style={{ '--i': idx } as CSSProperties}
              >
                {letter.company} · {letter.jobTitle}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Gerador */}
        <section className="no-print editorial-card space-y-4 p-6 lg:col-span-5">
          <h2 className="text-xl text-ink">Configurar nova carta</h2>

          {adaptedResumes.length > 0 && (
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Vincular a uma vaga já adaptada (opcional)
              </label>
              <select
                value={selectedAdaptedId}
                onChange={(e) => setSelectedAdaptedId(e.target.value)}
                className="field-input"
              >
                <option value="">Preencher manualmente...</option>
                {adaptedResumes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.job.title} — {item.job.company} ({item.afterScore}%)
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Cargo
              </label>
              <input
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                placeholder="Ex.: Analista de Produto"
                className="field-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Empresa
              </label>
              <input
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Ex.: Nubank"
                className="field-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Tom da carta
              </label>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as CoverLetter['tone'])}
                className="field-input"
              >
                <option value="profissional">Profissional</option>
                <option value="caloroso">Caloroso e próximo</option>
                <option value="direto">Direto ao ponto</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted">
                Idioma
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as JobInput['language'])}
                className="field-input"
              >
                <option value="pt-BR">Português (BR)</option>
                <option value="en">Inglês (EN)</option>
                <option value="es">Espanhol (ES)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-muted">
              Contexto / descrição da vaga (opcional)
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Cole os pontos principais da vaga para personalizar ainda mais..."
              className="field-input resize-y text-xs"
            />
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating || !hasResumeContent}
            className="btn-primary w-full"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Escrevendo carta... <ElapsedTime active={generating} />
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Gerar carta com IA
              </>
            )}
          </button>
          {generating && (
            <p className="mt-2 text-center text-[11px] text-muted">
              {AI_SLOW_HINT}
            </p>
          )}
        </section>

        {/* Visualização e Edição */}
        <section className="lg:col-span-7">
          {!activeLetter ? (
            <div className="no-print editorial-card flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-info-soft text-info">
                <Mail className="h-6 w-6" />
              </div>
              <h2 className="mt-4 text-xl text-ink">Nenhuma carta gerada ainda</h2>
              <p className="mt-1 max-w-sm text-sm text-muted">
                Selecione uma vaga adaptada ou informe o cargo ao lado para gerar sua carta pronta para enviar ou baixar em PDF.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-card-sm border border-line bg-card p-3">
                <span className="px-2 text-xs font-medium text-muted">
                  Edite livremente abaixo · Prévia pronta para PDF
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onRemoveLetter(activeLetter.id)}
                    className="btn-ghost min-h-0 px-2.5 py-1.5 text-xs text-danger hover:bg-danger-soft"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="btn-secondary min-h-0 px-3 py-1.5 text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Copiar texto
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const file = downloadCoverLetterPdf({
                        contact,
                        letter: activeLetter,
                      });
                      onNotify('success', `PDF "${file}" baixado diretamente!`);
                    }}
                    className="btn-primary min-h-0 px-3.5 py-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Baixar PDF
                  </button>
                </div>
              </div>

              <div className="no-print editorial-card space-y-3 p-5">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Assunto (para envio por e-mail)
                  </label>
                  <input
                    type="text"
                    value={activeLetter.subject}
                    onChange={(e) =>
                      onUpdateLetter(activeLetter.id, { subject: e.target.value })
                    }
                    className="field-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Corpo da carta
                  </label>
                  <textarea
                    rows={10}
                    value={activeLetter.body}
                    onChange={(e) =>
                      onUpdateLetter(activeLetter.id, { body: e.target.value })
                    }
                    className="field-input resize-y font-sans text-sm leading-relaxed"
                  />
                </div>
              </div>

              {/* Versão limpa imprimível da carta */}
              <article
                id="printable-document"
                className="rounded-card-sm border border-line bg-white p-8 text-[#0F172A] shadow-sm sm:p-10"
              >
                <header className="border-b border-[#E2E8F0] pb-4">
                  <h2 className="font-display text-2xl font-semibold text-[#0F172A]">
                    {contact.fullName || 'Seu Nome'}
                  </h2>
                  <p className="mt-1 text-xs text-[#64748B]">
                    {[contact.email, contact.phone, contact.location, contact.linkedin]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </header>
                <div className="mt-6 space-y-4 font-sans text-[14px] leading-[1.75] text-[#1E293B]">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#1D4ED8]">
                    {activeLetter.subject}
                  </p>
                  {activeLetter.body.split(/\n{2,}/).map((para, idx) => (
                    <p key={idx} className="whitespace-pre-line">
                      {para}
                    </p>
                  ))}
                </div>
              </article>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
