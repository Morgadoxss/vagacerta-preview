import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Briefcase,
  Download,
  FileText,
  Home,
  Layers,
  LogOut,
  Mail,
  Moon,
  MoreHorizontal,
  RotateCcw,
  Search,
  Sun,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  AdaptedResumeResult,
  ApplicationRecord,
  ExternalJob,
  JobAlert,
  JobInput,
} from '@shared/types';
import { ResumeImportModal } from './components/resume/ResumeImportModal';
import { AiConfigModal } from './components/ui/AiConfigModal';
import { ToastContainer, ToastItem } from './components/ui/ToastContainer';
import { AppTab, useAppState } from './hooks/useAppState';
import { useAuth } from './hooks/useAuth';
import { AdaptPage } from './pages/AdaptPage';
import { AdminPage } from './pages/AdminPage';
import { AlertsPage } from './pages/AlertsPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { HomePage } from './pages/HomePage';
import { JobsPage } from './pages/JobsPage';
import { LettersPage } from './pages/LettersPage';
import { LoginPage } from './pages/LoginPage';
import { ResumePage } from './pages/ResumePage';
import { checkApiHealth, fetchExternalJobDetails } from './services/api';
import { fetchServerUserData, saveServerUserData } from './services/auth';
import {
  checkMyAlerts,
  createAlert,
  deleteAlert,
  fetchAlerts,
  fetchSavedJobs,
  removeSavedJobServer,
  saveJobServer,
  updateAlert,
} from './services/jobsData';

type NavItem = { id: AppTab; label: string; icon: typeof Home };

// Abas principais (uso diário, igual ao destaque da tela inicial):
// as únicas na barra inferior do celular. Cartas NÃO fica aqui —
// vai para o menu "Mais", junto com as demais seções.
const PRIMARY_NAV_ITEMS: NavItem[] = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'curriculo', label: 'Currículo', icon: FileText },
  { id: 'vagas', label: 'Vagas', icon: Search },
  { id: 'adaptar', label: 'Adaptar', icon: Wand2 },
];

// Abas secundárias: vivem no menu "Mais" no celular (e na pílula do
// desktop, junto com as principais, como antes).
const OVERFLOW_NAV_ITEMS: NavItem[] = [
  { id: 'candidaturas', label: 'Candidaturas', icon: Briefcase },
  { id: 'alertas', label: 'Alertas', icon: Bell },
  { id: 'cartas', label: 'Cartas', icon: Mail },
];

const ADMIN_NAV_ITEM: NavItem = {
  id: 'usuarios' as AppTab,
  label: 'Usuários',
  icon: Users,
};

export function App() {
  const auth = useAuth();

  // Isolamento no navegador: cada conta tem sua chave de dados; o modo
  // local sem login usa a chave 'local'.
  const storageKey =
    auth.status === 'logged-in' && auth.user ? `user:${auth.user.id}` : 'local';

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
    toggleSavedJob,
    setSavedJobs,
    upsertAlert,
    removeAlert,
    setAlerts,
    setAiSettings,
    loadSampleProfile,
    exportBackupJson,
    clearAllData,
    replaceState,
  } = useAppState(storageKey);

  const [activeTab, setActiveTab] = useState<AppTab>('inicio');
  // Menu "Mais" da navegação móvel (Candidaturas, Alertas, Usuários).
  const [moreOpen, setMoreOpen] = useState(false);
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

  // Sincronização com o servidor quando há conta logada: ao entrar,
  // baixa os dados da conta (se houver) ou envia os dados locais desta
  // conta; depois, salva as mudanças com debounce. A chave da API do
  // Gemini nunca vai para o servidor (fica só no navegador).
  const serverSyncedRef = useRef(false);
  useEffect(() => {
    if (auth.status !== 'logged-in' || !auth.user || !auth.token) return;
    serverSyncedRef.current = false;
    let cancelled = false;
    (async () => {
      try {
        const serverData = await fetchServerUserData(auth.token as string);
        if (cancelled) return;
        const serverResume = serverData.resume as {
          contact?: { fullName?: string };
          content?: { summary?: string; experiences?: unknown[] };
        };
        const serverHasContent = Boolean(
          serverResume?.contact?.fullName ||
            serverResume?.content?.summary ||
            (Array.isArray(serverResume?.content?.experiences) &&
              serverResume.content.experiences.length > 0),
        );
        if (serverHasContent) {
          replaceState({
            resume: serverData.resume as never,
            analysis: null,
            adaptedResumes: serverData.adaptedResumes as never,
            coverLetters: serverData.coverLetters as never,
            applications: serverData.applications as never,
            savedJobs: state.savedJobs,
            alerts: state.alerts,
            aiSettings: state.aiSettings,
          });
        } else {
          await saveServerUserData(auth.token as string, {
            resume: state.resume,
            adaptedResumes: state.adaptedResumes,
            coverLetters: state.coverLetters,
            applications: state.applications,
          });
        }
        // Vagas salvas e alertas: o servidor manda quando tem; se o
        // servidor está vazio e o navegador tem, sobe o que está local.
        try {
          const [serverSaved, serverAlerts] = await Promise.all([
            fetchSavedJobs(auth.token as string),
            fetchAlerts(auth.token as string),
          ]);
          if (serverSaved.savedJobs.length > 0) {
            setSavedJobs(serverSaved.savedJobs);
          } else {
            for (const s of state.savedJobs) {
              await saveJobServer(auth.token as string, s.job).catch(() => {});
            }
          }
          if (serverAlerts.alerts.length > 0) {
            setAlerts(serverAlerts.alerts);
          } else {
            for (const a of state.alerts) {
              await createAlert(auth.token as string, {
                query: a.query,
                location: a.location,
                minSalary: a.minSalary,
              }).catch(() => {});
            }
          }
        } catch {
          // sem servidor: segue só com os dados locais da conta
        }
      } catch {
        // sem servidor de dados: segue só com os dados locais da conta
      } finally {
        if (!cancelled) serverSyncedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status, auth.user?.id]);

  useEffect(() => {
    if (auth.status !== 'logged-in' || !auth.token || !serverSyncedRef.current) {
      return;
    }
    const timer = setTimeout(() => {
      void saveServerUserData(auth.token as string, {
        resume: state.resume,
        adaptedResumes: state.adaptedResumes,
        coverLetters: state.coverLetters,
        applications: state.applications,
      }).catch(() => {
        // falha de rede não bloqueia o uso local
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [state, auth.status, auth.token]);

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

  const handleToggleSaveJob = useCallback(
    async (job: ExternalJob) => {
      const already = state.savedJobs.some((s) => s.job.id === job.id);
      toggleSavedJob(job);
      notify(
        'success',
        already ? 'Vaga removida das salvas.' : 'Vaga salva! Veja na aba Salvas.',
      );
      if (!auth.token) return; // modo local: fica só no navegador
      try {
        if (already) {
          await removeSavedJobServer(auth.token, job.id);
        } else {
          await saveJobServer(auth.token, job);
        }
      } catch {
        notify(
          'error',
          'Não foi possível sincronizar a vaga salva com o servidor — ela ficou só neste navegador.',
        );
      }
    },
    [state.savedJobs, auth.token, toggleSavedJob, notify],
  );

  const handleCreateAlert = useCallback(
    async (payload: { query: string; location: string; minSalary: number }) => {
      if (!auth.token) {
        // Modo local: alerta só neste navegador (sem envio de e-mail).
        upsertAlert({
          id: `alr-local-${Date.now().toString(36)}`,
          ...payload,
          active: true,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        return;
      }
      const { alert } = await createAlert(auth.token, payload);
      upsertAlert(alert);
    },
    [auth.token, upsertAlert],
  );

  const handleToggleAlert = useCallback(
    async (alert: JobAlert) => {
      const next = { ...alert, active: !alert.active };
      upsertAlert(next);
      if (!auth.token) return;
      try {
        const { alert: saved } = await updateAlert(auth.token, alert.id, {
          active: next.active,
        });
        upsertAlert(saved);
      } catch {
        upsertAlert(alert);
        notify('error', 'Não foi possível atualizar o alerta no servidor.');
      }
    },
    [auth.token, upsertAlert, notify],
  );

  const handleDeleteAlert = useCallback(
    async (id: string) => {
      removeAlert(id);
      if (!auth.token) return;
      try {
        await deleteAlert(auth.token, id);
      } catch {
        notify('error', 'Não foi possível excluir o alerta no servidor.');
      }
    },
    [auth.token, removeAlert, notify],
  );

  const handleCheckAlerts = useCallback(async (): Promise<string> => {
    if (!auth.token) {
      throw new Error('Entre com uma conta para verificar alertas por e-mail.');
    }
    const result = await checkMyAlerts(auth.token);
    return result.message;
  }, [auth.token]);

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

  // A aba "Usuários" só existe para a conta dono/admin — e só aparece
  // para ela, inclusive dentro do menu "Mais" (nunca para outros usuários).
  // Desktop mostra todas as abas na pílula do cabeçalho, como antes.
  const allNavItems: NavItem[] = auth.user?.isAdmin
    ? [...PRIMARY_NAV_ITEMS, ...OVERFLOW_NAV_ITEMS, ADMIN_NAV_ITEM]
    : [...PRIMARY_NAV_ITEMS, ...OVERFLOW_NAV_ITEMS];
  const overflowNavItems: NavItem[] = auth.user?.isAdmin
    ? [...OVERFLOW_NAV_ITEMS, ADMIN_NAV_ITEM]
    : OVERFLOW_NAV_ITEMS;
  const isOverflowActive = overflowNavItems.some(
    (item) => item.id === activeTab,
  );
  const activeAlertsCount = state.alerts.filter((a) => a.active).length;

  // Fecha o menu "Mais" com Escape e quando a aba muda por outro caminho
  // (ex.: um botão "Ver candidaturas" dentro de outra página).
  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  useEffect(() => {
    setMoreOpen(false);
  }, [activeTab]);

  const handleSignOut = useCallback(() => {
    setActiveTab('inicio');
    auth.signOut();
  }, [auth]);

  // Verificando sessão...
  if (auth.status === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-muted">
        <p className="text-sm">Carregando VagaCerta...</p>
      </div>
    );
  }

  // Sem sessão: só a tela de login (o resto do site fica bloqueado).
  if (auth.status === 'logged-out') {
    return (
      <LoginPage
        backendAvailable={auth.backendAvailable}
        googleError={auth.googleError}
        onAuthenticated={(user, token) => auth.signIn(user, token)}
        onEnterLocalMode={auth.enterLocalMode}
      />
    );
  }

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
            {allNavItems.map((item) => {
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

            {auth.status === 'logged-in' && auth.user ? (
              <span className="flex items-center gap-2">
                <span
                  className="hidden max-w-44 truncate rounded-full border border-line bg-card/90 px-3 py-1.5 text-xs font-medium text-ink sm:inline"
                  title={auth.user.email}
                >
                  {auth.user.email}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs"
                  title="Sair da conta"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Sair</span>
                </button>
              </span>
            ) : (
              <span
                className="hidden rounded-full border border-line bg-card/90 px-3 py-1.5 text-xs font-medium text-muted sm:inline"
                title="Sem conta: os dados ficam só neste navegador"
              >
                Modo local
              </span>
            )}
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
            savedJobs={state.savedJobs}
            onAdaptFromExternalJob={handleAdaptFromExternalJob}
            onSaveJobToApplications={handleSaveExternalJob}
            onToggleSaveJob={handleToggleSaveJob}
            onOpenAiConfig={() => setAiModalOpen(true)}
            onOpenImport={() => handleOpenImport('pdf')}
            onUseSampleProfile={handleUseSample}
            onNotify={notify}
          />
        )}

        {activeTab === 'alertas' && (
          <AlertsPage
            alerts={state.alerts}
            onCreateAlert={handleCreateAlert}
            onToggleAlert={handleToggleAlert}
            onDeleteAlert={handleDeleteAlert}
            onCheckAlerts={handleCheckAlerts}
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

        {activeTab === 'usuarios' && auth.user?.isAdmin && auth.token && (
          <AdminPage token={auth.token} onNotify={notify} />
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
            ·{' '}
            {auth.status === 'logged-in' && auth.user
              ? `Conta: ${auth.user.email} · seus dados ficam separados por conta.`
              : 'Modo local: seus dados ficam salvos localmente no navegador.'}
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

      {/* Navegação inferior no celular: 4 abas principais + "Mais" */}
      <nav
        className="no-print fixed bottom-0 left-0 right-0 z-30 flex bg-card/95 shadow-[0_-10px_28px_-16px_rgb(0_0_0/0.55)] backdrop-blur-md md:hidden"
        aria-label="Navegação móvel"
      >
        {PRIMARY_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-1 flex-col items-center justify-center py-1.5 text-[11px] font-medium ${
                isActive ? 'text-accent' : 'text-muted'
              }`}
            >
              <span
                className={`flex flex-col items-center gap-0.5 rounded-full px-3 py-1 ${
                  isActive ? 'bg-accent-soft' : ''
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate">{item.label.split(' ')[0]}</span>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          aria-label="Mais opções: Candidaturas, Alertas, Cartas e Usuários"
          aria-current={isOverflowActive ? 'page' : undefined}
          className={`flex flex-1 flex-col items-center justify-center py-1.5 text-[11px] font-medium ${
            isOverflowActive ? 'text-accent' : 'text-muted'
          }`}
        >
          <span
            className={`flex flex-col items-center gap-0.5 rounded-full px-3 py-1 ${
              isOverflowActive ? 'bg-accent-soft' : ''
            }`}
          >
            <span className="relative">
              <MoreHorizontal className="h-4 w-4" />
              {activeAlertsCount > 0 && (
                <span className="absolute -right-2 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-0.5 text-[9px] font-bold leading-none text-white">
                  {activeAlertsCount}
                </span>
              )}
            </span>
            <span className="truncate">Mais</span>
          </span>
        </button>
      </nav>

      {/* Menu "Mais": Candidaturas, Alertas, Cartas e (só para o dono) Usuários */}
      {moreOpen && (
        <div
          className="no-print fixed inset-0 z-40 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Mais opções"
        >
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={() => setMoreOpen(false)}
            className="absolute inset-0 bg-black/60"
          />
          <div className="absolute inset-x-0 bottom-0 rounded-t-[2rem] bg-card px-5 pb-7 pt-2 shadow-[0_-12px_36px_-12px_rgb(0_0_0/0.55)]">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line" />
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <span className="font-display text-base font-bold tracking-tight text-ink">
                  Mais opções
                </span>
                <p className="text-xs text-muted">
                  Todo o resto, num só lugar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Fechar menu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-accent-soft hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {overflowNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMoreOpen(false);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3.5 text-left text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-accent-soft text-accent-strong'
                      : 'text-ink hover:bg-accent-soft/60'
                  }`}
                >
                  <Icon className="h-5 w-5 shrink-0" />
                  <span className="flex-1">{item.label}</span>
                  {item.id === 'alertas' && activeAlertsCount > 0 && (
                    <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-strong">
                      {activeAlertsCount} ativo
                      {activeAlertsCount === 1 ? '' : 's'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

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
