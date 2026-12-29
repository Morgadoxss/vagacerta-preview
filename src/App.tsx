import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Briefcase,
  Download,
  FileText,
  Home,
  Mail,
  Menu,
  Moon,
  RotateCcw,
  Search,
  Sun,
  Users,
  Wand2,
} from 'lucide-react';
import {
  AdaptedResumeResult,
  ApplicationRecord,
  ExternalJob,
  JobAlert,
  JobInput,
} from '@shared/types';
import { ResumeImportModal } from './components/resume/ResumeImportModal';
import { EmailApplyModal } from './components/jobs/EmailApplyModal';
import { AiConfigModal } from './components/ui/AiConfigModal';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import {
  AppSidebar,
  SidebarLogo,
  type SidebarNavItem,
} from './components/ui/AppSidebar';
import { GlobalSearch } from './components/ui/GlobalSearch';
import { OnboardingTour } from './components/ui/OnboardingTour';
import type { ServerSaveStatus } from '@shared/saveStatus';
import { isSampleResume } from '@shared/sampleUtils';
import { ToastContainer, ToastItem } from './components/ui/ToastContainer';
import {
  buildSearchItems,
  hasSeenTour,
  markTourSeen,
} from './utils/onboarding';
import {
  AppTab,
  buildCloudPayload,
  mergeCloudPayloadIntoState,
  useAppState,
} from './hooks/useAppState';
import { useAuth } from './hooks/useAuth';
import { AdaptPage } from './pages/AdaptPage';
import { AdminPage } from './pages/AdminPage';
import { AlertsPage } from './pages/AlertsPage';
import { ApplicationsPage } from './pages/ApplicationsPage';
import { HomePage } from './pages/HomePage';
import { JobsPage } from './pages/JobsPage';
import { LettersPage } from './pages/LettersPage';
import { LoginPage } from './pages/LoginPage';
import { LegalModal, type LegalDocId } from './components/ui/LegalModal';
import { ResumePage } from './pages/ResumePage';
import { checkApiHealth, fetchExternalJobDetails } from './services/api';
import { fetchServerUserData, saveServerUserData } from './services/auth';
import { cloudCheckAlerts, loadCloudUserData, saveCloudUserData } from './services/supabase';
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

type NavItem = SidebarNavItem;

// Ordem da barra lateral: Início, Currículo,
// Adaptar, Cartas, Vagas, Candidaturas. Depois vêm as seções que só o
// VagaCerta tem (Alertas e Usuários). Sem submenus: tudo por clique direto.
const SIDEBAR_NAV_ITEMS: NavItem[] = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'curriculo', label: 'Currículo', icon: FileText },
  { id: 'adaptar', label: 'Adaptar', icon: Wand2 },
  { id: 'cartas', label: 'Cartas', icon: Mail },
  { id: 'vagas', label: 'Vagas', icon: Search },
  { id: 'candidaturas', label: 'Candidaturas', icon: Briefcase },
  { id: 'alertas', label: 'Alertas', icon: Bell },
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
    flushLocalSave,
  } = useAppState(storageKey);

  const [activeTab, setActiveTab] = useState<AppTab>('inicio');
  // Drawer da barra lateral no celular (hambúrguer).
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Busca global (Ctrl+K) e tour de boas-vindas.
  const [searchOpen, setSearchOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'pdf' | 'paste' | 'linkedin'>('pdf');
  const [aiModalOpen, setAiModalOpen] = useState(false);
  // Vaga cuja candidatura por e-mail está aberta (null = fechada).
  const [emailApplyJob, setEmailApplyJob] = useState<ExternalJob | null>(null);
  const [envKeyConfigured, setEnvKeyConfigured] = useState(false);
  // Se o login com Google está configurado: vem da única consulta ao
  // /api/health feita na abertura e é passado à tela de login — a
  // LoginPage não busca /api/auth/google/config separada (o health já
  // traz esse dado). null = ainda consultando.
  const [googleConfigured, setGoogleConfigured] = useState<boolean | null>(null);
  // Documento legal aberto no rodapé (null = nenhum).
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(null);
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
  // Status do salvamento automático no servidor (mostrado perto do
  // editor do currículo): "Salvando…" / "Salvo automaticamente às HH:MM"
  // / erro. O salvamento local no navegador é síncrono e não precisa
  // deste estado.
  const [serverSave, setServerSave] = useState<ServerSaveStatus>({
    state: 'idle',
    at: null,
  });
  // Timer do salvamento debounced + último estado confirmado: o botão
  // "Aplicar" cancela o timer e salva na hora com o estado atual.
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestStateRef = useRef(state);
  useEffect(() => {
    latestStateRef.current = state;
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    checkApiHealth()
      .then((res) => {
        if (cancelled) return;
        setEnvKeyConfigured(Boolean(res.envKeyConfigured));
        setGoogleConfigured(Boolean(res.googleConfigured));
      })
      .catch(() => {
        // servidor pode ainda estar iniciando
        if (!cancelled) setGoogleConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [auth.status, auth.authMode, auth.user?.id]);

  // Sincronização com a nuvem (Supabase RLS no GitHub Pages) ou com o
  // servidor Express local quando há conta logada. A chave pessoal do
  // Gemini nunca sai do navegador (é removida por buildCloudPayload).
  const serverSyncedRef = useRef(false);
  useEffect(() => {
    if (auth.status !== 'logged-in' || !auth.user || !auth.token) return;
    const activeUserId = auth.user.id;
    const activeToken = auth.token;
    const isSupabaseCloud = auth.authMode === 'supabase';
    serverSyncedRef.current = false;
    let cancelled = false;
    (async () => {
      try {
        if (isSupabaseCloud) {
          const cloudData = await loadCloudUserData(activeUserId);
          if (cancelled) return;
          if (!cloudData) {
            await saveCloudUserData(
              activeUserId,
              buildCloudPayload(latestStateRef.current),
            );
          } else {
            const { nextState, shouldUploadLocal } = mergeCloudPayloadIntoState(
              cloudData,
              latestStateRef.current,
            );
            if (shouldUploadLocal) {
              await saveCloudUserData(
                activeUserId,
                buildCloudPayload(latestStateRef.current),
              );
            } else {
              replaceState(nextState);
            }
          }
          return;
        }

        const serverData = await fetchServerUserData(activeToken);
        if (cancelled) return;
        const { nextState, shouldUploadLocal } = mergeCloudPayloadIntoState(
          {
            resume: serverData.resume,
            adaptedResumes: serverData.adaptedResumes,
            coverLetters: serverData.coverLetters,
            applications: serverData.applications,
          },
          latestStateRef.current,
        );
        if (shouldUploadLocal) {
          const payload = buildCloudPayload(latestStateRef.current);
          await saveServerUserData(activeToken, {
            resume: payload.resume,
            adaptedResumes: payload.adaptedResumes,
            coverLetters: payload.coverLetters,
            applications: payload.applications,
          });
        } else {
          replaceState(nextState);
        }
        // Vagas salvas e alertas: no modo Express o servidor mantém tabelas próprias.
        try {
          const [serverSaved, serverAlerts] = await Promise.all([
            fetchSavedJobs(activeToken),
            fetchAlerts(activeToken),
          ]);
          if (serverSaved.savedJobs.length > 0) {
            setSavedJobs(serverSaved.savedJobs);
          } else {
            for (const s of latestStateRef.current.savedJobs) {
              await saveJobServer(activeToken, s.job).catch(() => {});
            }
          }
          if (serverAlerts.alerts.length > 0) {
            setAlerts(serverAlerts.alerts);
          } else {
            for (const a of latestStateRef.current.alerts) {
              await createAlert(activeToken, {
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
        // falha de rede na sincronização inicial: segue com os dados locais da conta
      } finally {
        if (!cancelled) serverSyncedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.status, auth.user?.id, auth.authMode]);

  useEffect(() => {
    if (
      auth.status !== 'logged-in' ||
      !auth.user ||
      !auth.token ||
      !serverSyncedRef.current
    ) {
      return;
    }
    const activeUserId = auth.user.id;
    const activeToken = auth.token;
    const isSupabaseCloud = auth.authMode === 'supabase';
    // A edição já está no estado (e no navegador); o envio à nuvem/servidor
    // é debounced. O status fica visível perto do editor do currículo.
    setServerSave((prev) => ({ state: 'saving', at: prev.at }));
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      const payload = buildCloudPayload(state);
      const savePromise = isSupabaseCloud
        ? saveCloudUserData(activeUserId, payload)
        : saveServerUserData(activeToken, {
            resume: payload.resume,
            adaptedResumes: payload.adaptedResumes,
            coverLetters: payload.coverLetters,
            applications: payload.applications,
          });
      void savePromise
        .then(() => {
          setServerSave({ state: 'saved', at: new Date().toISOString() });
        })
        .catch(() => {
          // falha de rede não bloqueia o uso local; o dado continua
          // salvo no navegador e o próximo salvamento tenta de novo.
          setServerSave((prev) => ({ state: 'error', at: prev.at }));
        });
    }, 1500);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [state, auth.status, auth.user, auth.token, auth.authMode]);

  // "Aplicar" do editor manual: salva AGORA, sem esperar o debounce de
  // 1,5 s. Cancela o timer pendente (para não salvar duas vezes),
  // descarrega o salvamento local e envia o estado atual ao servidor/nuvem.
  const saveNow = useCallback(() => {
    flushLocalSave();
    if (
      auth.status !== 'logged-in' ||
      !auth.user ||
      !auth.token ||
      !serverSyncedRef.current
    ) {
      setServerSave({ state: 'saved', at: new Date().toISOString() });
      return;
    }
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const snap = latestStateRef.current;
    const payload = buildCloudPayload(snap);
    const savePromise =
      auth.authMode === 'supabase'
        ? saveCloudUserData(auth.user.id, payload)
        : saveServerUserData(auth.token, {
            resume: payload.resume,
            adaptedResumes: payload.adaptedResumes,
            coverLetters: payload.coverLetters,
            applications: payload.applications,
          });
    setServerSave((prev) => ({ state: 'saving', at: prev.at }));
    void savePromise
      .then(() => {
        setServerSave({ state: 'saved', at: new Date().toISOString() });
      })
      .catch(() => {
        setServerSave((prev) => ({ state: 'error', at: prev.at }));
      });
  }, [auth.status, auth.user, auth.token, auth.authMode, flushLocalSave]);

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

  const handleOpenImport = (mode: 'pdf' | 'paste' | 'linkedin' = 'pdf') => {
    setImportMode(mode);
    setImportOpen(true);
  };

  const handleUseSample = () => {
    loadSampleProfile();
    notify('success', 'Perfil de exemplo e vagas carregados!');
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

  // Candidatura enviada por e-mail (1 toque): registra como enviada, com
  // o e-mail do recrutador nas anotações e a versão adaptada vinculada.
  const handleRecordEmailApplication = useCallback(
    (job: ExternalJob, email: string, adapted?: AdaptedResumeResult) => {
      upsertApplication({
        id: `app-${Date.now()}`,
        company: job.company || 'Empresa alvo',
        role: job.title,
        location: job.location,
        workMode: job.workMode,
        url: job.url ?? '',
        status: 'enviada',
        matchScore: job.matchScore || 75,
        sentDate: new Date().toISOString().slice(0, 10),
        followUpDate: '',
        notes: `Candidatura enviada por e-mail para ${email}.`,
        adaptedResumeId: adapted?.id,
        updatedAt: new Date().toISOString(),
      });
      notify('success', 'Candidatura por e-mail registrada em Candidaturas.');
      setActiveTab('candidaturas');
    },
    [notify, upsertApplication],
  );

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
      if (auth.authMode !== 'backend' || !auth.token) return;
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
    [state.savedJobs, auth.authMode, auth.token, toggleSavedJob, notify],
  );

  const handleCreateAlert = useCallback(
    async (payload: { query: string; location: string; minSalary: number }) => {
      if (auth.authMode !== 'backend' || !auth.token) {
        // Modo local ou nuvem Supabase: salvo no estado (e sincronizado em payload no Supabase).
        upsertAlert({
          id: `alr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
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
    [auth.authMode, auth.token, upsertAlert],
  );

  const handleToggleAlert = useCallback(
    async (alert: JobAlert) => {
      const next = { ...alert, active: !alert.active, updatedAt: new Date().toISOString() };
      upsertAlert(next);
      if (auth.authMode !== 'backend' || !auth.token) return;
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
    [auth.authMode, auth.token, upsertAlert, notify],
  );

  const handleDeleteAlert = useCallback(
    async (id: string) => {
      removeAlert(id);
      if (auth.authMode !== 'backend' || !auth.token) return;
      try {
        await deleteAlert(auth.token, id);
      } catch {
        notify('error', 'Não foi possível excluir o alerta no servidor.');
      }
    },
    [auth.authMode, auth.token, removeAlert, notify],
  );

  const handleCheckAlerts = useCallback(async (): Promise<string> => {
    if (auth.authMode === 'supabase' && auth.status === 'logged-in') {
      try {
        const result = await cloudCheckAlerts('mine');
        return result.message;
      } catch {
        throw new Error(
          'Seus alertas estão salvos na sua conta na nuvem e as vagas que combinam ganham o selo “Alerta” na aba Vagas. O disparo por e-mail está sendo religado nesta versão.',
        );
      }
    }
    if (auth.authMode !== 'backend' || !auth.token) {
      throw new Error('Entre com uma conta para sincronizar seus alertas.');
    }
    const result = await checkMyAlerts(auth.token);
    return result.message;
  }, [auth.authMode, auth.status, auth.token]);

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
  // para ela, inclusive no drawer do celular (nunca para outros usuários).
  const sidebarNavItems: NavItem[] = auth.user?.isAdmin
    ? [...SIDEBAR_NAV_ITEMS, ADMIN_NAV_ITEM]
    : SIDEBAR_NAV_ITEMS;
  const activeAlertsCount = state.alerts.filter((a) => a.active).length;

  // Fecha o drawer com Escape, trava a rolagem do fundo enquanto ele
  // está aberto e fecha quando a aba muda por outro caminho (ex.: um
  // botão "Ver candidaturas" dentro de outra página).
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  useEffect(() => {
    setDrawerOpen(false);
  }, [activeTab]);

  const handleNavigate = useCallback((tab: AppTab) => {
    setActiveTab(tab);
    setDrawerOpen(false);
  }, []);

  const handleSignOut = useCallback(() => {
    setActiveTab('inicio');
    auth.signOut();
  }, [auth]);

  // Navega para a aba e foca um controle dela (usado pela busca global:
  // ex.: "Baixar PDF" abre Adaptar e foca o botão de baixar o PDF).
  const navigateAndFocus = useCallback((tab: AppTab, elementId: string) => {
    setActiveTab(tab);
    setDrawerOpen(false);
    window.setTimeout(() => {
      const el = document.getElementById(elementId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
      }
    }, 400);
  }, []);

  // Busca global: Ctrl+K / Cmd+K abre e fecha, em qualquer tela.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Tour de boas-vindas: 1 vez por conta, com uma pequena espera para
  // não piscar por cima do carregamento. Dispensar (por qualquer
  // caminho) marca como visto e ele não volta sozinho.
  const tourShownRef = useRef(false);
  useEffect(() => {
    tourShownRef.current = false;
  }, [storageKey]);
  useEffect(() => {
    if (auth.status === 'checking' || auth.status === 'logged-out') return;
    if (tourShownRef.current) return;
    tourShownRef.current = true;
    if (hasSeenTour(storageKey)) return;
    const timer = window.setTimeout(() => setTourOpen(true), 900);
    return () => window.clearTimeout(timer);
  }, [auth.status, storageKey]);

  const dismissTour = useCallback(() => {
    markTourSeen(storageKey);
    setTourOpen(false);
  }, [storageKey]);

  // Opções da busca global (seções + ações), montadas com os atalhos
  // reais do App. "Usuários" só entra quando a conta é do dono/admin.
  const searchItems = useMemo(
    () =>
      buildSearchItems({
        isAdmin: Boolean(auth.user?.isAdmin),
        onNavigate: handleNavigate,
        onOpenImport: handleOpenImport,
        onOpenAiConfig: () => setAiModalOpen(true),
        onToggleTheme: toggleTheme,
        onExportBackup: handleExportBackup,
        onSignOut: handleSignOut,
        onReplayTour: () => setTourOpen(true),
        onFocusAfterNavigate: navigateAndFocus,
      }),
    [
      auth.user?.isAdmin,
      handleNavigate,
      handleOpenImport,
      toggleTheme,
      handleExportBackup,
      handleSignOut,
      navigateAndFocus,
    ],
  );

  // Verificando sessão...
  if (auth.status === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg px-4 text-muted">
        <div className="w-full max-w-sm space-y-3" aria-label="Carregando VagaCerta">
          <div className="skeleton-shimmer h-8 w-2/3 rounded-field" />
          <div className="skeleton-shimmer h-4 w-full rounded-field" />
          <div className="skeleton-shimmer h-4 w-5/6 rounded-field" />
          <p className="pt-1 text-sm">Carregando VagaCerta...</p>
        </div>
      </div>
    );
  }

  // Sem sessão (ou redefinindo senha via link do Supabase): mostra a tela de login.
  if (auth.status === 'logged-out' || auth.passwordRecovery) {
    return (
      <LoginPage
        backendAvailable={auth.backendAvailable}
        authMode={auth.authMode}
        passwordRecovery={auth.passwordRecovery}
        onPasswordRecoveryDone={() => {
          auth.clearPasswordRecovery();
          notify('success', 'Senha atualizada com sucesso!');
        }}
        googleError={auth.googleError}
        googleConfigured={googleConfigured}
        onAuthenticated={(user, token, mode) => auth.signIn(user, token, mode)}
        onEnterLocalMode={auth.enterLocalMode}
      />
    );
  }

  return (
    <div className="min-h-screen bg-bg text-ink">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-full focus:bg-accent-fill focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-on-accent"
      >
        Pular para o conteúdo
      </a>

      {/* Cabeçalho móvel: hambúrguer óbvio + logo + tema */}
      <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-line/80 bg-bg/85 px-4 backdrop-blur-md md:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          aria-label="Abrir menu"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-strong"
        >
          <Menu className="h-5 w-5" />
        </button>
        <SidebarLogo onNavigate={handleNavigate} />
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="btn-secondary h-10 w-10 min-h-0 rounded-full p-0"
          aria-label="Buscar no site (Ctrl+K)"
          title="Buscar no site (Ctrl+K)"
        >
          <Search className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          className="btn-secondary h-10 w-10 min-h-0 rounded-full p-0"
          aria-label={theme === 'dark' ? 'Usar modo claro' : 'Usar modo escuro'}
          title={theme === 'dark' ? 'Usar modo claro' : 'Usar modo escuro'}
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4 text-cyan" />
          ) : (
            <Moon className="h-4 w-4 text-ink" />
          )}
        </button>
      </header>

      {/* Barra lateral fixa (desktop) */}
      <aside
        className="no-print fixed inset-y-0 left-0 z-40 hidden w-72 bg-card md:block"
        aria-label="Barra lateral"
      >
        <AppSidebar
          activeTab={activeTab}
          items={sidebarNavItems}
          activeAlertsCount={activeAlertsCount}
          geminiReady={geminiReady}
          hasBrowserKey={Boolean(state.aiSettings.apiKey.trim())}
          theme={theme}
          onToggleTheme={toggleTheme}
          onNavigate={handleNavigate}
          onOpenAiConfig={() => setAiModalOpen(true)}
          onSignOut={handleSignOut}
          onOpenSearch={() => setSearchOpen(true)}
          userEmail={auth.user?.email ?? null}
          isLoggedIn={auth.status === 'logged-in' && Boolean(auth.user)}
        />
      </aside>

      {/* Drawer móvel: a mesma lateral, deslizante */}
      {drawerOpen && (
        <div
          className="no-print fixed inset-0 z-50 md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <button
            type="button"
            aria-label="Fechar menu"
            onClick={() => setDrawerOpen(false)}
            className="overlay-in absolute inset-0 bg-black/60"
          />
          <div className="drawer-in absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-card shadow-[8px_0_36px_-12px_rgb(0_0_0/0.55)]">
            <AppSidebar
              activeTab={activeTab}
              items={sidebarNavItems}
              activeAlertsCount={activeAlertsCount}
              geminiReady={geminiReady}
              hasBrowserKey={Boolean(state.aiSettings.apiKey.trim())}
              theme={theme}
              onToggleTheme={toggleTheme}
              onNavigate={handleNavigate}
              onOpenAiConfig={() => setAiModalOpen(true)}
              onSignOut={handleSignOut}
              onOpenSearch={() => setSearchOpen(true)}
              userEmail={auth.user?.email ?? null}
              isLoggedIn={auth.status === 'logged-in' && Boolean(auth.user)}
              onClose={() => setDrawerOpen(false)}
            />
          </div>
        </div>
      )}

      <div className="md:pl-72">
      {/* Conteúdo principal */}
      <main id="conteudo" tabIndex={-1} className="page-container pt-6 outline-none sm:pt-8">
      {/* Se uma aba quebrar na renderização, só ela cai (com aviso) —
          o resto do site nunca fica em branco. A chave reseta o erro ao
          trocar de aba. */}
      <ErrorBoundary key={activeTab}>
      <div key={activeTab} className="page-in">
        {activeTab === 'inicio' && (
          <HomePage
            hasResumeContent={hasResumeContent}
            fullName={state.resume.contact.fullName}
            isSampleResume={isSampleResume(state.resume)}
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
            saveStatus={serverSave}
            loggedIn={auth.status === 'logged-in'}
            onUpdateResume={setResume}
            onApply={saveNow}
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
            envKeyConfigured={envKeyConfigured}
            savedJobs={state.savedJobs}
            alerts={state.alerts}
            storageKey={storageKey}
            onAdaptFromExternalJob={handleAdaptFromExternalJob}
            onSaveJobToApplications={handleSaveExternalJob}
            onToggleSaveJob={handleToggleSaveJob}
            onOpenEmailApply={setEmailApplyJob}
            onOpenAiConfig={() => setAiModalOpen(true)}
            onOpenImport={() => handleOpenImport('pdf')}
            onUseSampleProfile={handleUseSample}
            onNotify={notify}
          />
        )}

        {activeTab === 'alertas' && (
          <AlertsPage
            alerts={state.alerts}
            storageKey={storageKey}
            cloudOnly={auth.authMode === 'supabase'}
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
            envKeyConfigured={envKeyConfigured}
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
            onRecordEmailApplication={handleRecordEmailApplication}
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
            resume={state.resume}
            aiSettings={state.aiSettings}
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
      </div>
      </ErrorBoundary>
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
              ? auth.authMode === 'supabase'
                ? `Conta: ${auth.user.email} · dados sincronizados na nuvem (isolados por conta).`
                : `Conta: ${auth.user.email} · seus dados ficam separados por conta.`
              : 'Modo local: seus dados ficam salvos localmente no navegador.'}
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setLegalDoc('termos')}
              className="hover:text-ink"
            >
              Termos de Uso
            </button>
            <button
              type="button"
              onClick={() => setLegalDoc('privacidade')}
              className="hover:text-ink"
            >
              Política de Privacidade
            </button>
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
      </div>

      <ResumeImportModal
        open={importOpen}
        initialMode={importMode}
        aiSettings={state.aiSettings}
        currentContact={state.resume.contact}
        currentContent={state.resume.content}
        onClose={() => setImportOpen(false)}
        onUseSample={handleUseSample}
        onMerged={({ contact, content, report }) => {
          setResume((prev) => ({
            ...prev,
            contact,
            content,
          }));
          setAnalysis(null);
          setActiveTab('curriculo');
          const addedCount =
            report.addedExperiences.length +
            report.addedSkills.length +
            report.addedEducation.length;
          notify(
            'success',
            addedCount > 0
              ? `LinkedIn importado: ${addedCount} ${addedCount === 1 ? 'item novo' : 'itens novos'} no seu currículo. Confira o que foi adicionado e o que ainda falta.`
              : 'LinkedIn importado: seu currículo já tinha tudo — nada foi duplicado.',
          );
        }}
        onImported={({ contact, content }) => {
          setResume((prev) => ({
            ...prev,
            contact: {
              fullName: contact.fullName ?? '',
              headline: contact.headline ?? '',
              email: contact.email ?? '',
              phone: contact.phone ?? '',
              location: contact.location ?? '',
              // Nascimento declarado no texto importado entra; se o
              // texto não declara, mantém o que a pessoa já digitou.
              birthDate: contact.birthDate || prev.contact.birthDate || '',
              // PCD é marcação manual da própria pessoa: a
              // importação nunca cria nem apaga essa escolha.
              isPcd: prev.contact.isPcd === true,
              disabilityType: prev.contact.disabilityType || '',
              disabilityOther: prev.contact.disabilityOther || '',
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

      {emailApplyJob && (
        <EmailApplyModal
          job={emailApplyJob}
          adaptedResume={null}
          resume={state.resume}
          aiSettings={state.aiSettings}
          onClose={() => setEmailApplyJob(null)}
          onApplied={(job, email) => {
            setEmailApplyJob(null);
            handleRecordEmailApplication(job, email);
          }}
          onNotify={notify}
        />
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />

      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />

      {/* Se a busca ou o tour quebrarem na renderização, eles somem com
          um aviso em toast — o app por trás continua visível e usável. */}
      <ErrorBoundary
        fallback={null}
        onError={() =>
          notify('error', 'Não foi possível abrir a busca. Tente novamente.')
        }
      >
        <GlobalSearch
          open={searchOpen}
          items={searchItems}
          onClose={() => setSearchOpen(false)}
        />
      </ErrorBoundary>

      <ErrorBoundary
        fallback={null}
        onError={() =>
          notify('error', 'Não foi possível abrir o tour. Tente novamente.')
        }
      >
        <OnboardingTour
          open={tourOpen}
          suspended={searchOpen}
          onDone={dismissTour}
          onNavigate={handleNavigate}
        />
      </ErrorBoundary>
    </div>
  );
}

export default App;
