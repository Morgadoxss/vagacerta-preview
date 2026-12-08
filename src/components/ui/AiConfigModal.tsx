import { useState } from 'react';
import { CheckCircle2, KeyRound, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react';
import { AiSettings, GeminiModelId } from '@shared/types';
import { testGeminiConnection } from '../../services/api';

interface AiConfigModalProps {
  open: boolean;
  aiSettings: AiSettings;
  envKeyConfigured: boolean;
  onSave: (next: AiSettings) => void;
  onClose: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const MODEL_OPTIONS: Array<{
  id: GeminiModelId;
  label: string;
  desc: string;
}> = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Recomendado)',
    desc: 'Equilíbrio ideal entre qualidade de escrita, velocidade e análise ATS.',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon (Plano pago)',
    desc: 'Raciocínio avançado para vagas seniores e complexas (requer faturamento ativo).',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    desc: 'Respostas ultrarrápidas e menor consumo de cota.',
  },
];

export function AiConfigModal({
  open,
  aiSettings,
  envKeyConfigured,
  onSave,
  onClose,
  onNotify,
}: AiConfigModalProps) {
  const [apiKey, setApiKey] = useState(aiSettings.apiKey);
  const [model, setModel] = useState<GeminiModelId>(aiSettings.model);
  const [testing, setTesting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!open) return null;

  const handleTest = async () => {
    if (!apiKey.trim() && !envKeyConfigured) {
      setStatusMessage('Cole uma chave da API do Gemini acima para testar.');
      return;
    }
    setTesting(true);
    setStatusMessage(null);
    try {
      const res = await testGeminiConnection({ apiKey: apiKey.trim(), model });
      if (res.valid) {
        onSave({ apiKey: apiKey.trim(), model });
        setStatusMessage(`Conexão confirmada com ${res.model}!`);
        onNotify('success', `Gemini conectado (${res.model}).`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Falha ao testar chave.';
      setStatusMessage(msg);
      onNotify('error', msg);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = () => {
    onSave({ apiKey: apiKey.trim(), model });
    onNotify(
      'success',
      apiKey.trim()
        ? 'Configurações da IA Gemini salvas no navegador.'
        : 'Modo Local ativado (sem chave externa).',
    );
    onClose();
  };

  const handleClearKey = () => {
    setApiKey('');
    onSave({ apiKey: '', model });
    setStatusMessage('Chave removida do navegador. O app continuará usando o Modo Local.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-config-title"
    >
      <div className="editorial-card w-full max-w-lg p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-field bg-accent-soft text-accent-strong">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 id="ai-config-title" className="text-xl text-ink">
                Configurar Motor de IA
              </h2>
              <p className="text-xs text-muted">
                Conecte sua chave do Google Gemini ou use o Modo Local inteligente.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost -mr-2 -mt-2 h-9 w-9 p-0"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {envKeyConfigured && (
            <div className="flex items-center gap-2 rounded-field border border-success/30 bg-success-soft px-3.5 py-2.5 text-xs text-success-strong">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Já existe uma <code>GEMINI_API_KEY</code> configurada no arquivo{' '}
                <code>.env</code> do servidor.
              </span>
            </div>
          )}

          <div>
            <label htmlFor="gemini-key-input" className="mb-1.5 block text-sm font-medium text-ink">
              Chave da API do Google Gemini (opcional)
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                id="gemini-key-input"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIzaSy..."
                className="field-input pl-9 pr-10"
              />
              {apiKey && (
                <button
                  type="button"
                  onClick={handleClearKey}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-danger"
                  title="Remover chave salva"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-success" />
              Fica salva apenas no seu navegador e seus dados pessoais de contato nunca são enviados nos prompts.
            </p>
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink">
              Modelo Gemini
            </span>
            <div className="space-y-2">
              {MODEL_OPTIONS.map((opt) => (
                <label
                  key={opt.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-field border p-3 transition-colors ${
                    model === opt.id
                      ? 'border-accent bg-accent-soft/50'
                      : 'border-line hover:border-line-strong'
                  }`}
                >
                  <input
                    type="radio"
                    name="gemini-model"
                    checked={model === opt.id}
                    onChange={() => setModel(opt.id)}
                    className="mt-1 accent-[rgb(var(--accent))]"
                  />
                  <div>
                    <div className="text-sm font-medium text-ink">{opt.label}</div>
                    <div className="text-xs text-muted">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {statusMessage && (
            <div className="rounded-field border border-line bg-track/50 px-3.5 py-2.5 text-xs text-ink">
              {statusMessage}
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="btn-secondary"
          >
            {testing ? 'Testando conexão...' : 'Testar chave Gemini'}
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              Cancelar
            </button>
            <button type="button" onClick={handleSave} className="btn-primary">
              Salvar preferências
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
