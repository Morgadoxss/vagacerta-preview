import { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  Download,
  FileText,
  Home,
  Layers,
  Mail,
  Moon,
  RotateCcw,
  Search,
  Sun,
  Wand2,
} from 'lucide-react';
import {
  AdaptedResumeResult,
  ApplicationRecord,
  ExternalJob,
  JobInput,
} from '@shared/types';
import { ResumeImportModal } from './components/resume/ResumeImportModal';
import { AiConfigModal } from './components/ui/AiConfigModal';
import { ToastContainer, ToastItem } from './components/ui/ToastContainer';
import { AppTab, useAppState } from './hooks/useAppState';
import { AdaptPage } from './pages/AdaptPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { HomePage } from './pages/HomePage';
import { JobsPage } from './pages/JobsPage';
import { LettersPage } from './pages/LettersPage';
import { ResumePage } from './pages/ResumePage';
import { checkApiHealth, fetchExternalJobDetails } from './services/api';

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  icon: typeof Home;
}> = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'curriculo', label: 'Currículo', icon: FileText },
  { id: 'vagas', label: 'Vagas', icon: Search },
  { id: 'adaptar', label: 'Adaptar', icon: Wand2 },
  { id: 'cartas', label: 'Cartas', icon: Mail },
  { id: 'candidaturas', label: 'Candidaturas', icon: Briefcase },
];

export function App() {
  const {
    state,
    theme,
    hasResumeContent,
    toggleTheme,
    setResume,
    setAnalysis,
    addAdaptedResume,
    updateAdaptedResume,
    removeAdaptedResume,
    addCoverLetter,
    updateCoverLetter,
    removeCoverLetter,
    upsertApplication,
    removeApplication,
    setAiSettings,
    loadSampleProfile,
    exportBackupJson,
    clearAllData,
  } = useAppState();

  const [activeTab, setActiveTab] = useState<AppTab>('inicio');
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'pdf' | 'paste'>('pdf');
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [envKeyConfigured, setEnvKeyConfigured] = useState(false);
  const [selectedAdaptedId, setSelectedAdaptedId] = useState<string | null>(null);
  const [letterPrefillAdaptedId, setLetterPrefillAdaptedId] = useState<string | null>(
    null,
  );
  const [incomingJob, setIncomingJob] = useState<{
    job: JobInput;
    autoGenerate: boolean;
    token: number;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    checkApiHealth()
      .then((res) => setEnvKeyConfigured(Boolean(res.envKeyConfigured)))
      .catch(() => {
        // servidor pode ainda estar iniciando
      });
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (
      type: 'success' | 'error' | 'info',
      message: string,
      undo?: { label?: string; onUndo: () => void },
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, type, message, undoLabel: undo?.label, onUndo: undo?.onUndo },
      ]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6500);
    },
    [],
  );

  const handleOpenImport = (mode: 'pdf' | 'paste' = 'pdf') => {
    setImportMode(mode);
    setImportOpen(true);
  };

  const handleUseSample = () => {
    loadSampleProfile();
    notify('success', 'Perfil de exemplo (Mariana Costa) e vagas carregados!');
  };

  const handleSaveAsApplication = (adapted: AdaptedResumeResult) => {
    const newRecord: ApplicationRecord = {
      id: `app-${Date.now()}`,
      company: adapted.job.company || 'Empresa alvo',
      role: adapted.job.title,
      location: adapted.job.location,
      workMode: adapted.job.workMode,
      url: adapted.job.url ?? '',
      status: 'preparacao',
      matchScore: adapted.afterScore,
      sentDate: new Date().toISOString().slice(0, 10),
      followUpDate: '',
      notes: `Versão adaptada gerada (${adapted.afterScore}% de aderência).`,
      adaptedResumeId: adapted.id,
      updatedAt: new Date().toISOString(),
    };
    upsertApplication(newRecord);
    notify('success', `Vaga "${adapted.job.title}" salva em Candidaturas!`);
    setActiveTab('candidaturas');
  };

  const handleGoToLetter = (adapted: AdaptedResumeResult) => {
    setLetterPrefillAdaptedId(adapted.id);
    setActiveTab('cartas');
  };

  const handleOpenLetterForApp = (appRecord: ApplicationRecord) => {
    if (appRecord.adaptedResumeId) {
      setLetterPrefillAdaptedId(appRecord.adaptedResumeId);
    }
    setActiveTab('cartas');
  };

  const handleAdaptFromExternalJob = async (externalJob: ExternalJob) => {
    let fullDescription = externalJob.description;
    if (!externalJob.hasFullDescription) {
      try {
        const details = await fetchExternalJobDetails({
          source: externalJob.source,
          externalId: externalJob.externalId,
          url: externalJob.url,
        });
        if (details.description && details.description.length > 80) {
          fullDescription = details.description;
        }
      } catch {
        // segue com a descrição resumida se o site bloquear detalhes
      }
    }

    const mappedJob: JobInput = {
      title: externalJob.title,
      company: externalJob.company,
      location: externalJob.location,
      workMode: externalJob.workMode,
      url: externalJob.url,
      description: fullDescription,
      language: 'pt-BR',
      tone: 'equilibrado',
    };

    setIncomingJob({
      job: mappedJob,
      autoGenerate: hasResumeContent,
      token: Date.now(),
    });
    setActiveTab('adaptar');
    if (!hasResumeContent) {
      notify(
        'info',
        'Vaga carregada! Envie ou selecione o currículo exemplo para gerar sua versão.',
      );
    }
  };

  const handleSaveExternalJob = (externalJob: ExternalJob) => {
    upsertApplication({
      id: `app-${Date.now()}`,
      company: externalJob.company,
      role: externalJob.title,
      location: externalJob.location,
      workMode: externalJob.workMode,
      url: externalJob.url,
      status: 'preparacao',
      matchScore: externalJob.matchScore || 75,
      sentDate: new Date().toISOString().slice(0, 10),
      followUpDate: '',
      notes: `Encontrada em ${externalJob.sourceLabel}.`,
      updatedAt: new Date().toISOString(),
    });
    notify('success', `"${externalJob.title}" salva em Candidaturas.`);
  };

  const handleExportBackup = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vagacerta-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    notify('success', 'Backup JSON dos seus dados baixado (sem chaves de API).');
  };

  const geminiReady = Boolean(state.aiSettings.apiKey.trim() || envKeyConfigured);

  return (
    <div className="min-h-screen bg-bg text-ink pb-24 md:pb-12">
      {/* Cabeçalho clean futurista (oculto na impressão) */}
      <header className="no-print sticky top-0 z-30 border-b border-line/80 bg-bg/85 backdrop-blur-md">
        <div className="page-container flex h-16 items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('inicio')}
            className="flex shrink-0 items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-cyan text-white shadow-[0_4px_14px_-4px_rgb(var(--accent)/0.55)]">
              <Layers className="h-4.5 w-4.5" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-display text-lg font-bold tracking-tight text-ink">
                VagaCerta
              </span>
              <span className="hidden rounded-md bg-accent-soft px-1.5 py-0.5 font-display text-[10px] font-semibold uppercase tracking-wider text-accent-strong lg:inline-block">
                AI
              </span>
            </div>
          </button>

          {/* Navegação em pílula central */}
          <nav
            className="hidden items-center gap-0.5 rounded-full border border-line bg-card/85 p-1 md:flex"
            aria-label="Navegação principal"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-medium transition-colors lg:gap-1.5 lg:px-3.5 lg:text-[13px] ${
                    isActive
                      ? 'bg-accent-soft text-accent-strong'
                      : 'text-muted hover:text-ink'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Ações à direita */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setAiModalOpen(true)}
              className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                geminiReady
                  ? 'border-success/40 bg-success-soft text-success-strong'
                  : 'border-line bg-card/90 text-ink hover:border-accent/50'
              }`}
              title="Configurar chave do Google Gemini ou ver motor ativo"
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  geminiReady ? 'bg-success' : 'bg-cyan'
                }`}
              />
              <span className="hidden lg:inline">
                {geminiReady ? 'Gemini ativo' : 'Modo Local · IA'}
              </span>
              <span className="lg:hidden">{geminiReady ? 'Gemini' : 'IA'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="btn-secondary h-9 w-9 min-h-0 rounded-full p-0"
              aria-label={theme === 'dark' ? 'Usar modo claro' : 'Usar modo escuro'}
              title={theme === 'dark' ? 'Usar modo claro' : 'Usar modo escuro'}
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-cyan" />
              ) : (
                <Moon className="h-4 w-4 text-ink" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Conteúdo principal */}
      <main className="page-container pt-6 sm:pt-8">
        {activeTab === 'inicio' && (
          <HomePage
            hasResumeContent={hasResumeContent}
            fullName={state.resume.contact.fullName}
            analysis={state.analysis}
            adaptedResumes={state.adaptedResumes}
            applications={state.applications}
            onNavigate={setActiveTab}
            onOpenImport={handleOpenImport}
            onUseSample={handleUseSample}
            onSelectAdapted={(id) => setSelectedAdaptedId(id)}
          />
        )}

        {activeTab === 'curriculo' && (
          <ResumePage
            resume={state.resume}
            analysis={state.analysis}
            aiSettings={state.aiSettings}
            onUpdateResume={setResume}
            onSetAnalysis={setAnalysis}
            onOpenImport={handleOpenImport}
            onOpenAiConfig={() => setAiModalOpen(true)}
            onNotify={notify}
          />
        )}

        {activeTab === 'vagas' && (
          <JobsPage
            resume={state.resume}
            hasResumeContent={hasResumeContent}
            aiSettings={state.aiSettings}
            onAdaptFromExternalJob={handleAdaptFromExternalJob}
            onSaveJobToApplications={handleSaveExternalJob}
            onOpenAiConfig={() => setAiModalOpen(true)}
            onOpenImport={() => handleOpenImport('pdf')}
            onUseSampleProfile={handleUseSample}
            onNotify={notify}
          />
        )}

        {activeTab === 'adaptar' && (
          <AdaptPage
            resume={state.resume}
            hasResumeContent={hasResumeContent}
            adaptedResumes={state.adaptedResumes}
            selectedAdaptedId={selectedAdaptedId}
            aiSettings={state.aiSettings}
            onSelectAdaptedId={setSelectedAdaptedId}
            onAddAdapted={addAdaptedResume}
            onUpdateAdapted={updateAdaptedResume}
            onRemoveAdapted={removeAdaptedResume}
            onChangeTemplate={(template) =>
              setResume((prev) => ({ ...prev, template }))
            }
            onChangeAccent={(accent) =>
              setResume((prev) => ({ ...prev, accent }))
            }
            onSaveAsApplication={handleSaveAsApplication}
            onGoToLetter={handleGoToLetter}
            onUseSampleProfile={handleUseSample}
            onOpenImport={() => handleOpenImport('pdf')}
            onOpenAiConfig={() => setAiModalOpen(true)}
            onNotify={notify}
            incomingJob={incomingJob}
            onConsumedIncomingJob={() => setIncomingJob(null)}
          />
        )}

        {activeTab === 'cartas' && (
          <LettersPage
            contact={state.resume.contact}
            resumeContent={state.resume.content}
            hasResumeContent={hasResumeContent}
            adaptedResumes={state.adaptedResumes}
            prefillAdaptedId={letterPrefillAdaptedId}
            coverLetters={state.coverLetters}
            aiSettings={state.aiSettings}
            onAddLetter={addCoverLetter}
            onUpdateLetter={updateCoverLetter}
            onRemoveLetter={removeCoverLetter}
            onNotify={notify}
          />
        )}

        {activeTab === 'candidaturas' && (
          <ApplicationsPage
            applications={state.applications}
            adaptedResumes={state.adaptedResumes}
            onUpsertApplication={upsertApplication}
            onRemoveApplication={removeApplication}
            onOpenAdapted={(adaptedId) => {
              setSelectedAdaptedId(adaptedId);
              setActiveTab('adaptar');
            }}
            onOpenLetterForApp={handleOpenLetterForApp}
            onNotify={notify}
          />
        )}
      </main>

      {/* Rodapé minimalista */}
      <footer className="no-print page-container mt-14 border-t border-line pt-6 text-xs text-muted">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p>
            <strong className="font-display text-sm font-semibold text-ink">
              VagaCerta
            </strong>{' '}
            ·{' '}
            <a
              href="https://github.com/Morgadoxss"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-accent hover:underline"
            >
              © 2026 Morgadoxss
            </a>{' '}
            · Seus dados ficam salvos localmente no navegador.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 hover:text-ink"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar backup JSON
            </button>
            <button
              type="button"
              onClick={() => {
                if (
                  window.confirm(
                    'Deseja limpar todos os currículos, cartas e candidaturas salvos neste navegador?',
                  )
                ) {
                  clearAllData();
                  setSelectedAdaptedId(null);
                  setActiveTab('inicio');
                  notify('info', 'Sessão reiniciada do zero.');
                }
              }}
              className="inline-flex items-center gap-1.5 hover:text-danger"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reiniciar / Limpar dados
            </button>
          </div>
        </div>
      </footer>

      {/* Navegação inferior no celular */}
      <nav
        className="no-print fixed bottom-0 left-0 right-0 z-30 flex border-t border-line bg-card/95 backdrop-blur-md md:hidden"
        aria-label="Navegação móvel"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${
                isActive ? 'text-accent' : 'text-muted'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="truncate">{item.label.split(' ')[0]}</span>
            </button>
          );
        })}
      </nav>

      <ResumeImportModal
        open={importOpen}
        initialMode={importMode}
        aiSettings={state.aiSettings}
        onClose={() => setImportOpen(false)}
        onUseSample={handleUseSample}
        onImported={({ contact, content }) => {
          setResume((prev) => ({
            ...prev,
            contact: {
              fullName: contact.fullName ?? '',
              headline: contact.headline ?? '',
              email: contact.email ?? '',
              phone: contact.phone ?? '',
              location: contact.location ?? '',
              linkedin: contact.linkedin ?? '',
              portfolio: contact.portfolio ?? '',
            },
            content,
          }));
          setAnalysis(null);
          setActiveTab('adaptar');
          notify(
            'success',
            `Currículo${contact.fullName ? ` de "${contact.fullName}"` : ''} lido automaticamente! Agora é só informar o cargo e tocar em Gerar currículo com IA.`,
          );
        }}
        onNotify={(type, msg) => notify(type, msg)}
      />

      <AiConfigModal
        open={aiModalOpen}
        aiSettings={state.aiSettings}
        envKeyConfigured={envKeyConfigured}
        onSave={setAiSettings}
        onClose={() => setAiModalOpen(false)}
        onNotify={(type, msg) => notify(type, msg)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
