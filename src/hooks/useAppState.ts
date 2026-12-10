import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdaptedResumeResult,
  AiSettings,
  ApplicationRecord,
  CoverLetter,
  DEFAULT_SECTION_ORDER,
  GeminiModelId,
  JobAlert,
  ResumeAnalysis,
  ResumeDocument,
  SavedJob,
} from '@shared/types';
import { getAccentPreset, getTemplateMeta } from '@shared/resumeThemes';
import {
  isLegacySampleResume,
  isSampleApplication,
  isSampleResume,
  migrateLegacySampleResume,
} from '@shared/sampleUtils';
import {
  EMPTY_RESUME,
  SAMPLE_APPLICATIONS,
  SAMPLE_RESUME,
} from '../data/samples';

const STATE_KEY_PREFIX = 'vc-state-v1';

function stateKey(storageKey: string): string {
  // Isolamento no navegador: cada conta tem sua própria chave; o modo
  // local sem login usa a chave 'local'. Trocar de conta nunca mostra os
  // dados da conta anterior.
  return `${STATE_KEY_PREFIX}:${storageKey}`;
}
const THEME_KEY = 'vc-theme';

export type AppTab =
  | 'inicio'
  | 'curriculo'
  | 'vagas'
  | 'adaptar'
  | 'cartas'
  | 'candidaturas'
  | 'alertas'
  | 'usuarios';
export type ThemeMode = 'light' | 'dark';

export interface PersistedState {
  resume: ResumeDocument;
  analysis: ResumeAnalysis | null;
  adaptedResumes: AdaptedResumeResult[];
  coverLetters: CoverLetter[];
  applications: ApplicationRecord[];
  savedJobs: SavedJob[];
  alerts: JobAlert[];
  aiSettings: AiSettings;
}

const DEFAULT_PERSISTED_STATE: PersistedState = {
  resume: EMPTY_RESUME,
  analysis: null,
  adaptedResumes: [],
  coverLetters: [],
  applications: [],
  savedJobs: [],
  alerts: [],
  aiSettings: {
    apiKey: '',
    model: 'gemini-4-hydrogen',
  },
};

function loadInitialState(storageKey: string): PersistedState {
  try {
    const raw = localStorage.getItem(stateKey(storageKey));
    if (!raw) return DEFAULT_PERSISTED_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    // O currículo de exemplo nunca vira dado do usuário:
    // se ele estava salvo no navegador, volta vazio — a pessoa importa o
    // PDF dela para substituir. O exemplo continua disponível pelo botão
    // "Testar com exemplo pronto", só não persiste como se fosse dela.
    const parsedResume = parsed.resume as ResumeDocument | undefined;
    // Migração do exemplo legado: quem carregou o exemplo antigo
    // antes de 2026-12-10 ainda tem o dado guardado com a identidade
    // antiga. Ele é neutralizado na carga (vira o exemplo genérico
    // atual, "Seu nome") e continua sendo exemplo — o conteúdo de
    // demonstração é preservado e o nome antigo nunca aparece.
    const legacyMigratedResume =
      parsedResume && isLegacySampleResume(parsedResume)
        ? migrateLegacySampleResume(parsedResume)
        : null;
    const effectiveResume = legacyMigratedResume ?? parsedResume;
    const resume: ResumeDocument =
      effectiveResume && !legacyMigratedResume && isSampleResume(effectiveResume)
        ? EMPTY_RESUME
        : effectiveResume
          ? {
            ...EMPTY_RESUME,
            ...effectiveResume,
            // Migração: currículos salvos antes do campo Objetivo ganham
            // o campo vazio e a seção no topo da ordem, sem perder nada.
            content: {
              ...EMPTY_RESUME.content,
              ...(effectiveResume.content ?? {}),
              objective:
                typeof effectiveResume.content?.objective === 'string'
                  ? effectiveResume.content.objective
                  : '',
              sectionOrder: (() => {
                const order = Array.isArray(effectiveResume.content?.sectionOrder)
                  ? [...effectiveResume.content.sectionOrder]
                  : [...DEFAULT_SECTION_ORDER];
                return order.includes('objective')
                  ? order
                  : ['objective', ...order];
              })(),
            },
            template: getTemplateMeta(effectiveResume.template).id,
            accent: getAccentPreset(effectiveResume.accent).id,
          }
          : EMPTY_RESUME;
    const savedModel = parsed.aiSettings?.model as string | undefined;
    const normalizedModel: GeminiModelId =
      savedModel === 'gemini-4-argon'
        ? 'gemini-4-carbon'
        : savedModel === 'gemini-4-hydrogen' ||
            savedModel === 'gemini-4-carbon' ||
            savedModel === 'gemini-3.5-flash-lite'
          ? savedModel
          : 'gemini-4-hydrogen';
    return {
      resume,
      analysis: parsed.analysis ?? null,
      adaptedResumes: Array.isArray(parsed.adaptedResumes) ? parsed.adaptedResumes : [],
      coverLetters: Array.isArray(parsed.coverLetters) ? parsed.coverLetters : [],
      applications: Array.isArray(parsed.applications)
        ? parsed.applications.filter((a) => !isSampleApplication(a))
        : [],
      savedJobs: Array.isArray(parsed.savedJobs) ? parsed.savedJobs : [],
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      aiSettings: {
        apiKey: parsed.aiSettings?.apiKey ?? '',
        model: normalizedModel,
      },
    };
  } catch {
    return DEFAULT_PERSISTED_STATE;
  }
}

function loadInitialTheme(): ThemeMode {
  try {
    const stored = localStorage.getItem(THEME_KEY);
    if (stored === 'dark' || stored === 'light') return stored;
  } catch {
    // ignorar indisponibilidade de storage
  }
  return 'light';
}

export function useAppState(storageKey: string) {
  const [state, setState] = useState<PersistedState>(() =>
    loadInitialState(storageKey),
  );
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);

  // Último estado confirmado: o botão "Aplicar" descarrega o
  // salvamento local na hora, sem esperar o efeito de persistência.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  /** Grava o estado atual no navegador imediatamente (síncrono). */
  const flushLocalSave = useCallback(() => {
    try {
      localStorage.setItem(stateKey(storageKey), JSON.stringify(stateRef.current));
    } catch {
      // ignorar erro de cota
    }
  }, [storageKey]);

  // Troca de conta (ou entrada/saída do modo local): carrega só os dados
  // daquela chave — nunca os da conta anterior.
  useEffect(() => {
    setState(loadInitialState(storageKey));
  }, [storageKey]);

  useEffect(() => {
    try {
      localStorage.setItem(stateKey(storageKey), JSON.stringify(state));
    } catch {
      // ignorar erro de cota
    }
  }, [state, storageKey]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#070B14' : '#F8FAFD');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignorar
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const setResume = useCallback(
    (updater: ResumeDocument | ((prev: ResumeDocument) => ResumeDocument)) => {
      setState((prev) => ({
        ...prev,
        resume:
          typeof updater === 'function'
            ? { ...updater(prev.resume), updatedAt: new Date().toISOString() }
            : { ...updater, updatedAt: new Date().toISOString() },
      }));
    },
    [],
  );

  const setAnalysis = useCallback((analysis: ResumeAnalysis | null) => {
    setState((prev) => ({ ...prev, analysis }));
  }, []);

  const addAdaptedResume = useCallback((item: AdaptedResumeResult) => {
    setState((prev) => ({
      ...prev,
      adaptedResumes: [item, ...prev.adaptedResumes.filter((x) => x.id !== item.id)],
    }));
  }, []);

  const updateAdaptedResume = useCallback(
    (id: string, updater: (prev: AdaptedResumeResult) => AdaptedResumeResult) => {
      setState((prev) => ({
        ...prev,
        adaptedResumes: prev.adaptedResumes.map((item) =>
          item.id === id ? updater(item) : item,
        ),
      }));
    },
    [],
  );

  const removeAdaptedResume = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      adaptedResumes: prev.adaptedResumes.filter((item) => item.id !== id),
    }));
  }, []);

  const addCoverLetter = useCallback((letter: CoverLetter) => {
    setState((prev) => ({
      ...prev,
      coverLetters: [letter, ...prev.coverLetters.filter((x) => x.id !== letter.id)],
    }));
  }, []);

  const updateCoverLetter = useCallback(
    (id: string, patch: Partial<CoverLetter>) => {
      setState((prev) => ({
        ...prev,
        coverLetters: prev.coverLetters.map((item) =>
          item.id === id ? { ...item, ...patch } : item,
        ),
      }));
    },
    [],
  );

  const removeCoverLetter = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      coverLetters: prev.coverLetters.filter((item) => item.id !== id),
    }));
  }, []);

  const upsertApplication = useCallback((record: ApplicationRecord) => {
    setState((prev) => {
      const exists = prev.applications.some((item) => item.id === record.id);
      return {
        ...prev,
        applications: exists
          ? prev.applications.map((item) => (item.id === record.id ? record : item))
          : [record, ...prev.applications],
      };
    });
  }, []);

  const removeApplication = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      applications: prev.applications.filter((item) => item.id !== id),
    }));
  }, []);

  const setAiSettings = useCallback((aiSettings: AiSettings) => {
    setState((prev) => ({ ...prev, aiSettings }));
  }, []);

  const toggleSavedJob = useCallback((job: SavedJob['job']) => {
    setState((prev) => {
      const exists = prev.savedJobs.some((s) => s.job.id === job.id);
      return {
        ...prev,
        savedJobs: exists
          ? prev.savedJobs.filter((s) => s.job.id !== job.id)
          : [
              {
                id: `svd-${Date.now().toString(36)}`,
                job,
                savedAt: new Date().toISOString(),
              },
              ...prev.savedJobs,
            ],
      };
    });
  }, []);

  const setSavedJobs = useCallback((savedJobs: SavedJob[]) => {
    setState((prev) => ({ ...prev, savedJobs }));
  }, []);

  const upsertAlert = useCallback((alert: JobAlert) => {
    setState((prev) => {
      const exists = prev.alerts.some((a) => a.id === alert.id);
      return {
        ...prev,
        alerts: exists
          ? prev.alerts.map((a) => (a.id === alert.id ? alert : a))
          : [alert, ...prev.alerts],
      };
    });
  }, []);

  const removeAlert = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      alerts: prev.alerts.filter((a) => a.id !== id),
    }));
  }, []);

  const setAlerts = useCallback((alerts: JobAlert[]) => {
    setState((prev) => ({ ...prev, alerts }));
  }, []);

  const loadSampleProfile = useCallback(() => {
    setState((prev) => ({
      ...prev,
      resume: { ...SAMPLE_RESUME, updatedAt: new Date().toISOString() },
      applications:
        prev.applications.length > 0 ? prev.applications : SAMPLE_APPLICATIONS,
    }));
  }, []);

  const exportBackupJson = useCallback(() => {
    const safeState: PersistedState = {
      ...state,
      aiSettings: { ...state.aiSettings, apiKey: '' }, // nunca exporta a chave no arquivo
    };
    return JSON.stringify(safeState, null, 2);
  }, [state]);

  const clearAllData = useCallback(() => {
    setState(DEFAULT_PERSISTED_STATE);
  }, []);

  /** Substitui o estado inteiro (usado ao carregar os dados da conta do servidor). */
  const replaceState = useCallback((next: PersistedState) => {
    setState(next);
  }, []);

  const hasResumeContent = Boolean(
    state.resume.contact.fullName.trim() ||
      state.resume.content.summary.trim() ||
      state.resume.content.experiences.length > 0 ||
      state.resume.content.skills.length > 0,
  );

  return {
    state,
    theme,
    hasResumeContent,
    toggleTheme,
    flushLocalSave,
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
  };
}
