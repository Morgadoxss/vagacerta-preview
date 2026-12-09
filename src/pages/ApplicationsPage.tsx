import { CSSProperties, useState } from 'react';
import {
  Briefcase,
  Calendar,
  ExternalLink,
  FileText,
  Mail,
  MessagesSquare,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  AdaptedResumeResult,
  AiSettings,
  ApplicationRecord,
  ApplicationStatus,
  ResumeDocument,
} from '@shared/types';
import { STATUS_CONFIG, StatusPill } from '../components/ui/StatusPill';
import { SectionHelpButton } from '../components/ui/HelpModal';
import { InterviewTrainer } from '../components/interview/InterviewTrainer';

interface ApplicationsPageProps {
  applications: ApplicationRecord[];
  adaptedResumes: AdaptedResumeResult[];
  resume: ResumeDocument;
  aiSettings: AiSettings;
  onUpsertApplication: (record: ApplicationRecord) => void;
  onRemoveApplication: (id: string) => void;
  onOpenAdapted: (adaptedId: string) => void;
  onOpenLetterForApp: (app: ApplicationRecord) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const ALL_STATUSES: ApplicationStatus[] = [
  'preparacao',
  'enviada',
  'em_analise',
  'entrevista',
  'oferta',
  'recusada',
];

const EMPTY_FORM: Omit<ApplicationRecord, 'id' | 'updatedAt'> = {
  company: '',
  role: '',
  location: '',
  workMode: 'Remoto',
  url: '',
  status: 'preparacao',
  matchScore: 80,
  sentDate: new Date().toISOString().slice(0, 10),
  followUpDate: '',
  notes: '',
  adaptedResumeId: undefined,
  coverLetterId: undefined,
};

export function ApplicationsPage({
  applications,
  adaptedResumes,
  resume,
  aiSettings,
  onUpsertApplication,
  onRemoveApplication,
  onOpenAdapted,
  onOpenLetterForApp,
  onNotify,
}: ApplicationsPageProps) {
  const [filterStatus, setFilterStatus] = useState<ApplicationStatus | 'todas'>('todas');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  // Candidatura cujo treino de entrevista está aberto (null = fechado).
  const [trainerApp, setTrainerApp] = useState<ApplicationRecord | null>(null);

  const filtered =
    filterStatus === 'todas'
      ? applications
      : applications.filter((a) => a.status === filterStatus);

  // Resumo do funil: totais por etapa, para ver de relance onde estão as
  // candidaturas. Candidaturas antigas sem a etapa nova continuam válidas.
  const countByStatus = (status: ApplicationStatus) =>
    applications.filter((a) => a.status === status).length;
  const inProgress =
    countByStatus('enviada') + countByStatus('em_analise') + countByStatus('entrevista');

  const openNewModal = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEditModal = (record: ApplicationRecord) => {
    setEditingId(record.id);
    setForm({
      company: record.company,
      role: record.role,
      location: record.location,
      workMode: record.workMode,
      url: record.url,
      status: record.status,
      matchScore: record.matchScore,
      sentDate: record.sentDate,
      followUpDate: record.followUpDate,
      notes: record.notes,
      adaptedResumeId: record.adaptedResumeId,
      coverLetterId: record.coverLetterId,
    });
    setModalOpen(true);
  };

  const handleSaveModal = () => {
    if (!form.company.trim() || !form.role.trim()) {
      onNotify('error', 'Informe ao menos a empresa e o cargo da vaga.');
      return;
    }
    onUpsertApplication({
      ...form,
      id: editingId ?? `app-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    });
    setModalOpen(false);
    onNotify(
      'success',
      editingId ? 'Candidatura atualizada.' : 'Candidatura adicionada ao painel.',
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl text-ink sm:text-3xl">Minhas Candidaturas</h1>
            <SectionHelpButton section="candidaturas" />
          </div>
          <p className="mt-1 text-sm text-muted">
            Acompanhe etapas, datas de retorno, anotações e versões de currículo enviadas para cada empresa.
          </p>
        </div>

        <button type="button" onClick={openNewModal} className="btn-primary">
          <Plus className="h-4 w-4" />
          Nova candidatura
        </button>
      </div>

      {/* Resumo do funil */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Total', value: applications.length },
          { label: 'Em andamento', value: inProgress },
          { label: 'Entrevistas', value: countByStatus('entrevista') },
          { label: 'Ofertas', value: countByStatus('oferta') },
        ].map((item) => (
          <div key={item.label} className="editorial-card px-4 py-3 text-center">
            <p className="text-2xl font-bold tabular-nums text-ink">{item.value}</p>
            <p className="text-xs text-muted">{item.label}</p>
          </div>
        ))}
      </div>

      {/* Filtros por pílula */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFilterStatus('todas')}
          className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
            filterStatus === 'todas'
              ? 'border-accent bg-accent-soft text-accent-strong'
              : 'border-line bg-card text-muted hover:text-ink'
          }`}
        >
          Todas ({applications.length})
        </button>
        {ALL_STATUSES.map((status) => {
          const count = applications.filter((a) => a.status === status).length;
          return (
            <button
              key={status}
              type="button"
              onClick={() => setFilterStatus(status)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors ${
                filterStatus === status
                  ? 'border-accent bg-accent-soft text-accent-strong'
                  : 'border-line bg-card text-muted hover:text-ink'
              }`}
            >
              {STATUS_CONFIG[status].label} ({count})
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="editorial-card flex flex-col items-center justify-center border-dashed px-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent-strong">
            <Briefcase className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-xl text-ink">
            Nenhuma candidatura nesta etapa ainda
          </h2>
          <p className="mt-1 max-w-md text-sm text-muted">
            Adapte um currículo na aba “Adaptar à Vaga” e clique em “Salvar vaga”, ou registre uma vaga manualmente.
          </p>
          <button type="button" onClick={openNewModal} className="btn-soft mt-4">
            Registrar vaga manualmente
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((appItem, idx) => (
            <article
              key={appItem.id}
              className="stagger-in card-hover editorial-card p-5"
              style={{ '--i': idx % 8 } as CSSProperties}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-field bg-info-soft font-display text-lg font-semibold text-info">
                    {appItem.company.charAt(0).toUpperCase() || 'V'}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg text-ink">{appItem.role}</h2>
                      <StatusPill status={appItem.status} />
                    </div>
                    <p className="text-sm text-muted">
                      {appItem.company}
                      {appItem.location ? ` · ${appItem.location}` : ''}
                      {appItem.workMode ? ` · ${appItem.workMode}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-success-soft px-3 py-1 text-xs font-medium text-success-strong tabular-nums">
                    {appItem.matchScore}% palavras-chave
                  </span>
                  <select
                    value={appItem.status}
                    onChange={(e) =>
                      onUpsertApplication({
                        ...appItem,
                        status: e.target.value as ApplicationStatus,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    aria-label="Alterar etapa da candidatura"
                    className="field-input w-auto py-1.5 text-xs"
                  >
                    {ALL_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {STATUS_CONFIG[st].label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => openEditModal(appItem)}
                    className="btn-secondary min-h-0 px-3 py-1.5 text-xs"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRemoveApplication(appItem.id);
                      onNotify('info', 'Candidatura removida.');
                    }}
                    className="rounded p-1.5 text-muted hover:bg-danger-soft hover:text-danger"
                    title="Remover candidatura"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
                <div className="md:col-span-8">
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Anotações
                  </label>
                  <textarea
                    rows={2}
                    value={appItem.notes}
                    onChange={(e) =>
                      onUpsertApplication({
                        ...appItem,
                        notes: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    placeholder="Ex.: falar com a Ana do RH na sexta..."
                    className="field-input resize-y text-xs"
                  />
                  <span className="mt-1 block text-[11px] text-muted">
                    Salvo automaticamente enquanto você digita.
                  </span>
                </div>

                <div className="flex flex-col justify-between gap-2 md:col-span-4">
                  <div className="space-y-1 text-xs text-muted">
                    {appItem.sentDate && (
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-accent" />
                        Enviada em: <span className="text-ink">{appItem.sentDate}</span>
                      </div>
                    )}
                    {appItem.followUpDate && (
                      <div className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-info" />
                        Lembrete: <span className="text-ink">{appItem.followUpDate}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {appItem.adaptedResumeId && (
                      <button
                        type="button"
                        onClick={() => onOpenAdapted(appItem.adaptedResumeId!)}
                        className="btn-soft min-h-0 px-2.5 py-1.5 text-xs"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Ver currículo
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenLetterForApp(appItem)}
                      className="btn-secondary min-h-0 px-2.5 py-1.5 text-xs"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Carta
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrainerApp(appItem)}
                      className="btn-secondary min-h-0 px-2.5 py-1.5 text-xs"
                      title="Treinar entrevista para essa vaga"
                    >
                      <MessagesSquare className="h-3.5 w-3.5" />
                      Treinar entrevista
                    </button>
                    {appItem.url && (
                      <a
                        href={appItem.url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-ghost min-h-0 px-2.5 py-1.5 text-xs"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Vaga
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Modal de criar/editar candidatura */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="editorial-card w-full max-w-lg p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-xl text-ink">
                {editingId ? 'Editar candidatura' : 'Nova candidatura'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-ghost h-9 w-9 p-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Empresa
                </label>
                <input
                  type="text"
                  value={form.company}
                  onChange={(e) => setForm((p) => ({ ...p, company: e.target.value }))}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Cargo
                </label>
                <input
                  type="text"
                  value={form.role}
                  onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Cidade / Local
                </label>
                <input
                  type="text"
                  value={form.location}
                  onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Modelo
                </label>
                <select
                  value={form.workMode}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      workMode: e.target.value as ApplicationRecord['workMode'],
                    }))
                  }
                  className="field-input"
                >
                  <option value="Remoto">Remoto</option>
                  <option value="Híbrido">Híbrido</option>
                  <option value="Presencial">Presencial</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Etapa
                </label>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      status: e.target.value as ApplicationStatus,
                    }))
                  }
                  className="field-input"
                >
                  {ALL_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {STATUS_CONFIG[st].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Compatibilidade (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.matchScore}
                  onChange={(e) =>
                    setForm((p) => ({
                      ...p,
                      matchScore: Number(e.target.value) || 0,
                    }))
                  }
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Data de envio
                </label>
                <input
                  type="date"
                  value={form.sentDate}
                  onChange={(e) => setForm((p) => ({ ...p, sentDate: e.target.value }))}
                  className="field-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  Lembrete de retorno
                </label>
                <input
                  type="date"
                  value={form.followUpDate}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, followUpDate: e.target.value }))
                  }
                  className="field-input"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">
                  Link da vaga
                </label>
                <input
                  type="url"
                  value={form.url}
                  onChange={(e) => setForm((p) => ({ ...p, url: e.target.value }))}
                  placeholder="https://..."
                  className="field-input"
                />
              </div>
              {adaptedResumes.length > 0 && (
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Currículo adaptado vinculado
                  </label>
                  <select
                    value={form.adaptedResumeId ?? ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        adaptedResumeId: e.target.value || undefined,
                      }))
                    }
                    className="field-input"
                  >
                    <option value="">Nenhum</option>
                    {adaptedResumes.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.job.title} — {a.job.company} ({a.afterScore}%)
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-muted">
                  Anotações
                </label>
                <textarea
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  className="field-input"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-line pt-4">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="btn-ghost"
              >
                Cancelar
              </button>
              <button type="button" onClick={handleSaveModal} className="btn-primary">
                Salvar candidatura
              </button>
            </div>
          </div>
        </div>
      )}

      {trainerApp && (
        <InterviewTrainer
          job={(() => {
            const adapted = trainerApp.adaptedResumeId
              ? adaptedResumes.find((a) => a.id === trainerApp.adaptedResumeId)
              : undefined;
            if (adapted) {
              return {
                title: adapted.job.title,
                company: adapted.job.company,
                description: adapted.job.description,
                location: adapted.job.location,
                workMode: adapted.job.workMode,
              };
            }
            return {
              title: trainerApp.role,
              company: trainerApp.company,
              description: trainerApp.notes || '',
              location: trainerApp.location,
              workMode: trainerApp.workMode,
            };
          })()}
          resumeContent={resume.content}
          aiSettings={aiSettings}
          onClose={() => setTrainerApp(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
