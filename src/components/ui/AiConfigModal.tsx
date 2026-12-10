import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  HelpCircle,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AiSettings, GeminiModelId } from '@shared/types';
import {
  removePersonalKeyLabel,
  removePersonalKeyMessage,
} from '@shared/geminiResilience';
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
    desc: 'Respostas ultrarrápidas e menor consumo de cota. Costuma responder quando o Hydrogen está sobrecarregado.',
  },
];

/** Link direto para a página onde se cria a chave gratuita do Gemini. */
const AI_STUDIO_KEYS_URL = 'https://aistudio.google.com/apikey';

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
  // Passo a passo aberto por padrão quando ainda não há chave salva.
  const [showSteps, setShowSteps] = useState(!aiSettings.apiKey.trim());

  if (!open) return null;

  const hasKey = apiKey.trim().length > 0;
  const maskedTail = hasKey ? apiKey.trim().slice(-4) : '';

  const handleTest = async () => {
    if (!apiKey.trim() && !envKeyConfigured) {
      setStatusMessage('Cole uma chave do Gemini acima para testar.');
      return;
    }
    setTesting(true);
    setStatusMessage(null);
    try {
      const res = await testGeminiConnection({ apiKey: apiKey.trim(), model });
      if (res.valid) {
        onSave({ apiKey: apiKey.trim(), model });
        // Com o campo vazio, o teste valida a chave automática do
        // site — a confirmação diz isso, para ninguém achar que
        // testou uma chave que nem digitou.
        if (res.keySource === 'server') {
          setStatusMessage(`Chave automática do site confirmada (${res.model}).`);
          onNotify('success', 'Chave automática do Gemini confirmada.');
        } else {
          setStatusMessage(`Conexão confirmada com ${res.model}!`);
          onNotify('success', `Gemini conectado (${res.model}).`);
        }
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
        ? 'Chave do Gemini salva no navegador.'
        : envKeyConfigured
          ? 'Chave removida. O site continua usando a chave automática do Gemini.'
          : 'Modo Local ativado (sem chave externa).',
    );
    onClose();
  };

  const handleClearKey = () => {
    setApiKey('');
    onSave({ apiKey: '', model });
    setStatusMessage(removePersonalKeyMessage(envKeyConfigured));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-config-title"
    >
      <div className="editorial-card max-h-[90vh] w-full max-w-lg overflow-y-auto p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-field bg-accent-soft text-accent-strong">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 id="ai-config-title" className="text-xl text-ink">
                {envKeyConfigured
                  ? 'IA do Google (Gemini)'
                  : 'Ativar a IA do Google (Gemini)'}
              </h2>
              <p className="text-xs text-muted">
                {envKeyConfigured
                  ? 'Já está ligada para todo mundo — a chave abaixo é opcional.'
                  : 'Use a IA do Google no site — ou continue no Modo Local, que também é grátis.'}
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
          {/* Gemini automático do site: ligado para todo mundo, sem a
              pessoa precisar colar chave nenhuma. */}
          {envKeyConfigured ? (
            <div className="flex items-center gap-2 rounded-field border border-success/30 bg-success-soft px-3.5 py-2.5 text-xs text-success-strong">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Gemini automático ligado — o site já usa a IA do Google para
                todo mundo. Você não precisa colar chave nenhuma.
              </span>
            </div>
          ) : (
            <div className="rounded-field border border-line bg-track/50 px-3.5 py-2.5 text-xs leading-relaxed text-ink">
              O Gemini automático do site ainda não está ligado — o dono do
              site liga uma vez só nas configurações do servidor. Enquanto
              isso, quem quiser já pode colar a própria chave aqui (grátis).
            </div>
          )}

          {/* O que é a chave — explicado do zero, sem jargão. */}
          <div className="flex items-start gap-2 rounded-field border border-line bg-track/50 px-3.5 py-3 text-xs leading-relaxed text-ink">
            <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" />
            <p>
              <strong>O que é isso?</strong> O Gemini é a inteligência
              artificial (IA) do Google. Para o site usar ela, é preciso uma
              chave — um código gratuito que o Google dá, parecido com uma
              senha.{' '}
              {envKeyConfigured ? (
                <>
                  O site já usa uma chave automática para todo mundo, então a
                  chave aqui embaixo é só para quem quiser usar a própria —
                  por exemplo, se a chave do site atingir o limite do dia.
                </>
              ) : (
                <>
                  O site também pode ter uma chave automática para todo mundo
                  (o dono do site liga uma vez só); enquanto isso, a chave
                  aqui embaixo é para quem quiser usar a própria.
                </>
              )}{' '}
              Com a chave, a IA fica mais esperta: melhora e adapta melhor o
              seu currículo e inclui vagas do Indeed e do CIEE na busca. Sem
              chave nenhuma, o site continua funcionando no Modo Local, de
              graça, com a IA mais simples.
            </p>
          </div>

          {hasKey && (
            <div className="flex items-center gap-2 rounded-field border border-success/30 bg-success-soft px-3.5 py-2.5 text-xs text-success-strong">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Gemini conectado — chave terminada em{' '}
                <code>••••{maskedTail}</code>. A chave completa nunca aparece
                na tela.
              </span>
            </div>
          )}

          <div>
            <label htmlFor="gemini-key-input" className="mb-1.5 block text-sm font-medium text-ink">
              Sua chave do Gemini (opcional)
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                id="gemini-key-input"
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Cole aqui a chave — começa com AIza..."
                autoComplete="off"
                className="field-input pl-9 pr-10"
              />
              {apiKey && (
                <button
                  type="button"
                  onClick={handleClearKey}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-danger"
                  title="Remover chave salva"
                  aria-label="Remover chave salva"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-success" />
              É grátis — não precisa pagar nada. A chave fica salva apenas no
              seu navegador e seus dados pessoais de contato nunca são
              enviados nos prompts.
            </p>
            {hasKey && (
              <button
                type="button"
                onClick={handleClearKey}
                className="mt-1.5 text-xs font-medium text-danger hover:underline"
              >
                {removePersonalKeyLabel(envKeyConfigured)}
              </button>
            )}
          </div>

          {/* Passo a passo para conseguir a chave grátis. */}
          <div className="rounded-field border border-line">
            <button
              type="button"
              onClick={() => setShowSteps((v) => !v)}
              aria-expanded={showSteps}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-3 text-left text-sm font-medium text-ink"
            >
              <span>Como conseguir a chave grátis</span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-muted transition-transform ${
                  showSteps ? 'rotate-180' : ''
                }`}
              />
            </button>
            {showSteps && (
              <ol className="list-decimal space-y-2 border-t border-line px-3.5 py-3 pl-8 text-xs leading-relaxed text-ink">
                <li>
                  Abra o{' '}
                  <a
                    href={AI_STUDIO_KEYS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-accent-strong hover:underline"
                  >
                    Google AI Studio
                    <ExternalLink className="h-3 w-3" />
                  </a>{' '}
                  e entre com a sua conta do Google.
                </li>
                <li>
                  Toque em <strong>“Get API key”</strong> e depois em{' '}
                  <strong>“Create API key”</strong> (criar chave).
                </li>
                <li>
                  Copie a chave que aparecer — ela começa com{' '}
                  <code>AIza...</code>.
                </li>
                <li>
                  Volte aqui, cole a chave no campo acima e toque em{' '}
                  <strong>“Testar chave”</strong>.
                </li>
              </ol>
            )}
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
            {testing ? 'Testando conexão...' : 'Testar chave'}
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn-ghost">
              Cancelar
            </button>
            <button type="button" onClick={handleSave} className="btn-primary">
              Salvar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
