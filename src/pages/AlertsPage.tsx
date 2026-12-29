import { CSSProperties, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Loader2,
  MailWarning,
  MapPin,
  Search,
  Trash2,
} from 'lucide-react';
import type { JobAlert } from '@shared/types';
import { SectionHelpButton } from '../components/ui/HelpModal';
import { checkApiHealth } from '../services/api';

interface AlertsPageProps {
  alerts: JobAlert[];
  /** Chave por conta (`user:<id>` ou `local`) — a auto-verificação fica só nela. */
  storageKey: string;
  /** true quando hospedado estaticamente (GitHub Pages + Supabase sem SMTP). */
  cloudOnly?: boolean;
  onCreateAlert: (payload: {
    query: string;
    location: string;
    minSalary: number;
  }) => Promise<void>;
  onToggleAlert: (alert: JobAlert) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
  onCheckAlerts: () => Promise<string>;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

type EmailStatus = 'loading' | 'ready' | 'missing' | 'unknown';

const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function AlertsPage({
  alerts,
  storageKey,
  cloudOnly = false,
  onCreateAlert,
  onToggleAlert,
  onDeleteAlert,
  onCheckAlerts,
  onNotify,
}: AlertsPageProps) {
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [minSalary, setMinSalary] = useState('');
  const [creating, setCreating] = useState(false);
  const [checking, setChecking] = useState(false);
  const [lastCheck, setLastCheck] = useState('');
  const [emailStatus, setEmailStatus] = useState<EmailStatus>('loading');
  const [scheduledCheck, setScheduledCheck] = useState<boolean | null>(null);
  const autoCheckedRef = useRef(false);

  // Estado do envio de e-mail (vem do /api/health) + auto-verificação
  // 1x por dia ao abrir a aba — sem agendador externo, os e-mails saem
  // quando o usuário abre o app; o agendador externo é o ideal (ver abaixo).
  useEffect(() => {
    let cancelled = false;
    checkApiHealth()
      .then((health) => {
        if (cancelled) return;
        setEmailStatus(health.alertsEmailConfigured ? 'ready' : 'missing');
        setScheduledCheck(health.alertsCheckConfigured ?? null);
      })
      .catch(() => {
        if (!cancelled) setEmailStatus('unknown');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (autoCheckedRef.current) return;
    if (alerts.length === 0) return;
    autoCheckedRef.current = true;
    const key = `vagacerta-alerts-lastcheck:${storageKey}`;
    let last = 0;
    try {
      last = Number(window.localStorage.getItem(key) ?? 0) || 0;
    } catch {
      last = 0;
    }
    if (Date.now() - last < AUTO_CHECK_INTERVAL_MS) return;
    (async () => {
      try {
        const message = await onCheckAlerts();
        try {
          window.localStorage.setItem(key, String(Date.now()));
        } catch {
          // sem localStorage: a próxima abertura tenta de novo
        }
        setLastCheck(`Verificação automática: ${message}`);
      } catch {
        // Auto-verificação é silenciosa: o botão manual mostra o erro.
      }
    })();
    // Só na abertura da aba.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alerts.length]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) {
      onNotify('error', 'Informe um cargo ou palavra-chave com ao menos 2 letras.');
      return;
    }
    setCreating(true);
    try {
      await onCreateAlert({
        query: query.trim(),
        location: location.trim(),
        minSalary: Math.max(0, Math.round(Number(minSalary) || 0)),
      });
      setQuery('');
      setLocation('');
      setMinSalary('');
      onNotify(
        'success',
        cloudOnly && emailStatus !== 'ready'
          ? 'Alerta criado e salvo na sua conta! As vagas que combinam ganham o selo “Alerta” na aba Vagas.'
          : 'Alerta criado! Você recebe um e-mail quando aparecer vaga nova.',
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Não foi possível criar o alerta.');
    } finally {
      setCreating(false);
    }
  };

  const handleCheck = async () => {
    setChecking(true);
    try {
      const message = await onCheckAlerts();
      setLastCheck(message);
      onNotify('success', message);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Não foi possível verificar os alertas.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl text-ink sm:text-3xl">Alertas de vagas</h1>
          <SectionHelpButton section="alertas" />
        </div>
        <p className="mt-1 text-sm text-muted">
          {cloudOnly && emailStatus !== 'ready'
            ? 'Crie alertas com o seu perfil: as vagas que combinam aparecem na aba Vagas com o selo “Alerta”.'
            : 'Receba um e-mail quando aparecer uma vaga nova com o seu perfil. Cada vaga só é avisada uma vez — sem spam.'}
        </p>
      </div>

      {/* Estado do envio de e-mail */}
      <div
        className={`rounded-card border px-4 py-3 text-sm leading-relaxed ${
          emailStatus === 'ready'
            ? 'border-accent-border bg-accent-soft text-accent-strong'
            : 'border-warn/40 bg-warn-soft/50 text-ink'
        }`}
      >
        {emailStatus === 'loading' && (
          <p className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Verificando se os e-mails de alerta estão ativos…
          </p>
        )}
        {emailStatus === 'ready' && (
          <p className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <strong>E-mails de alerta ativos.</strong> Quando aparecer vaga
              nova para os seus alertas, você recebe por e-mail — e as vagas
              também aparecem na aba Vagas com o selo “Alerta”.
              {scheduledCheck === false &&
                ' A verificação automática diária ainda não está agendada: sem ela, os e-mails saem quando você abre o app ou toca em “Verificar alertas agora”.'}
            </span>
          </p>
        )}
        {emailStatus === 'missing' && cloudOnly && (
          <p className="flex items-start gap-2">
            <MailWarning className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <strong>Alertas salvos na sua conta na nuvem.</strong> Eles já
              funcionam no site (as vagas correspondentes aparecem na aba Vagas
              com o selo “Alerta”). O disparo automático por e-mail requer um
              servidor com SendGrid/SMTP ativo.
            </span>
          </p>
        )}
        {emailStatus === 'missing' && !cloudOnly && (
          <div className="space-y-2">
            <p className="flex items-start gap-2">
              <MailWarning className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>E-mails de alerta ainda não estão ativos.</strong>{' '}
                Seus alertas já funcionam no site (as vagas novas aparecem na
                aba Vagas com o selo “Alerta”), mas o e-mail só é enviado
                depois de ativar o envio gratuito:
              </span>
            </p>
            <ol className="list-decimal space-y-1 pl-8 text-xs">
              <li>
                Crie uma conta gratuita no{' '}
                <a
                  href="https://sendgrid.com"
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-accent hover:underline"
                >
                  SendGrid
                </a>{' '}
                (100 e-mails por dia, sem cartão).
              </li>
              <li>
                Em Settings → Sender Authentication → Single Sender
                Verification, verifique o Gmail que será o remetente.
              </li>
              <li>
                Em Settings → API Keys, crie uma chave com permissão{' '}
                <strong>Mail Send</strong> e guarde-a (ela só aparece uma vez).
              </li>
              <li>
                No Render (serviço vagacerta-preview → Environment), adicione{' '}
                <code className="rounded bg-track px-1 py-0.5">SENDGRID_API_KEY</code>{' '}
                com a chave e{' '}
                <code className="rounded bg-track px-1 py-0.5">SMTP_FROM</code>{' '}
                com o Gmail verificado. Aguarde o deploy terminar.
              </li>
              <li>
                Para a verificação automática todo dia (sem precisar abrir o
                app), o dono do site configura{' '}
                <code className="rounded bg-track px-1 py-0.5">ALERTS_CHECK_TOKEN</code>{' '}
                no Render e cria um agendador gratuito (ex.: cron-job.org, 1x
                ao dia) fazendo POST em{' '}
                <code className="rounded bg-track px-1 py-0.5">
                  /api/alerts/run
                </code>{' '}
                com o cabeçalho{' '}
                <code className="rounded bg-track px-1 py-0.5">x-alerts-token</code>.
              </li>
            </ol>
          </div>
        )}
        {emailStatus === 'unknown' && (
          <p>
            Não foi possível verificar o estado dos e-mails agora — tente
            recarregar a página.
          </p>
        )}
      </div>

      <form onSubmit={handleCreate} className="editorial-card space-y-3 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <BellRing className="h-4 w-4 text-accent" />
          Criar alerta
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label htmlFor="alert-query" className="mb-1 block text-xs font-medium text-muted">
              Cargo ou palavra-chave
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                id="alert-query"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ex.: Estágio TI, Analista Administrativo"
                className="field-input pl-9"
              />
            </div>
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="alert-location" className="mb-1 block text-xs font-medium text-muted">
              Localidade (opcional)
            </label>
            <div className="relative">
              <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                id="alert-location"
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ex.: Mogi das Cruzes"
                className="field-input pl-9"
              />
            </div>
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="alert-min-salary" className="mb-1 block text-xs font-medium text-muted">
              Salário mínimo R$ (opcional)
            </label>
            <input
              id="alert-min-salary"
              type="number"
              min={0}
              step={100}
              value={minSalary}
              onChange={(e) => setMinSalary(e.target.value)}
              placeholder="Ex.: 2000"
              className="field-input"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={creating} className="btn-primary">
            {creating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Criando...
              </>
            ) : (
              <>
                <Bell className="h-4 w-4" />
                Criar alerta
              </>
            )}
          </button>
          <button
            type="button"
            onClick={handleCheck}
            disabled={checking}
            className="btn-secondary"
          >
            {checking ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verificando...
              </>
            ) : (
              <>
                <BellRing className="h-4 w-4" />
                Verificar alertas agora
              </>
            )}
          </button>
        </div>
        {lastCheck && (
          <p className="text-xs font-medium text-ink" aria-live="polite">
            {lastCheck}
          </p>
        )}
        <p className="text-[11px] text-muted">
          A verificação busca vagas novas nos portais e envia no máximo 1
          e-mail por alerta, com até 5 vagas. Ao abrir esta aba, a verificação
          roda sozinha 1x por dia. Para verificar sozinho todo dia sem abrir o
          app, o dono do site pode agendar a verificação (ver o aviso acima).
        </p>
      </form>

      {alerts.length === 0 ? (
        <div className="editorial-card flex flex-col items-center justify-center px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-strong">
            <Bell className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-xl text-ink">Nenhum alerta criado</h2>
          <p className="mt-1 max-w-md text-sm text-muted">
            Crie seu primeiro alerta acima e deixe o VagaCerta avisar quando
            aparecer uma vaga do seu perfil.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert, idx) => (
            <article
              key={alert.id}
              className="stagger-in card-hover editorial-card flex flex-wrap items-center justify-between gap-3 p-4"
              style={{ '--i': idx % 8 } as CSSProperties}
            >
              <div>
                <p className="font-medium text-ink">
                  {alert.query}
                  {alert.location ? ` · ${alert.location}` : ''}
                  {alert.minSalary > 0 ? ` · a partir de R$ ${alert.minSalary}` : ''}
                </p>
                <p className="text-xs text-muted">
                  Criado em {new Date(alert.createdAt).toLocaleDateString('pt-BR')} ·{' '}
                  {alert.active ? 'Ativo' : 'Pausado'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onToggleAlert(alert)}
                  className="btn-secondary min-h-0 px-3 py-1.5 text-xs"
                >
                  {alert.active ? 'Pausar' : 'Ativar'}
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteAlert(alert.id)}
                  className="rounded p-1.5 text-muted hover:bg-danger-soft hover:text-danger"
                  title="Excluir alerta"
                  aria-label="Excluir alerta"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
