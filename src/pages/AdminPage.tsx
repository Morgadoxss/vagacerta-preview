import { useEffect, useState } from 'react';
import { BellRing, Loader2, ShieldAlert, Users } from 'lucide-react';
import {
  fetchAdminStats,
  fetchAdminUsers,
  type AdminUserRow,
} from '../services/auth';
import { checkAllAlertsAdmin } from '../services/jobsData';
import { isStaticHost } from '../services/auth';
import {
  cloudAdminStats,
  cloudAdminUsers,
  cloudCheckAlerts,
} from '../services/supabase';

interface AdminPageProps {
  token: string;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminPage({ token, onNotify }: AdminPageProps) {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [stats, setStats] = useState<{
    totalUsers: number;
    loginsLast7Days: number;
    usersWithData: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkingAlerts, setCheckingAlerts] = useState(false);
  const [alertsResult, setAlertsResult] = useState('');

  const handleCheckAllAlerts = async () => {
    setCheckingAlerts(true);
    try {
      const result = isStaticHost()
        ? await cloudCheckAlerts('all')
        : await checkAllAlertsAdmin(token);
      setAlertsResult(result.message);
      onNotify('success', result.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível verificar os alertas.';
      setAlertsResult(msg);
      onNotify('error', msg);
    } finally {
      setCheckingAlerts(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [u, s] = isStaticHost()
          ? await Promise.all([cloudAdminUsers(), cloudAdminStats()])
          : await Promise.all([fetchAdminUsers(token), fetchAdminStats(token)]);
        if (cancelled) return;
        setUsers(u.users);
        setStats(s);
      } catch (err) {
        if (cancelled) return;
        const msg = isStaticHost()
          ? 'O painel do dono na nuvem ainda não foi ativado (função admin do Supabase). Siga o passo a passo em supabase/README.md no repositório para publicar as funções e os segredos — nenhum dado de usuário é exposto enquanto isso.'
          : err instanceof Error
            ? err.message
            : 'Não foi possível carregar os usuários.';
        setError(msg);
        onNotify('error', msg);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, onNotify]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl text-ink sm:text-3xl">
          <Users className="h-6 w-6 text-accent" />
          Usuários do site
        </h1>
        <p className="mt-1 text-sm text-muted">
          Painel da conta dono: quem usa o site e o quanto usa. Você vê só
          metadados de uso — nunca o conteúdo do currículo, da carta ou das
          candidaturas de ninguém, nem senhas ou códigos.
        </p>
      </div>

      <section className="editorial-card space-y-2 p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
          <BellRing className="h-4 w-4 text-accent" />
          Alertas de vagas de todos os usuários
        </h2>
        <p className="text-xs text-muted">
          Verifica os alertas ativos de todos os usuários e envia e-mail só
          para quem tem vaga nova (cada vaga é avisada uma única vez).
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCheckAllAlerts}
            disabled={checkingAlerts}
            className="btn-secondary"
          >
            {checkingAlerts ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verificando...
              </>
            ) : (
              <>
                <BellRing className="h-4 w-4" />
                Verificar alertas de todos agora
              </>
            )}
          </button>
          {alertsResult && (
            <p className="text-xs font-medium text-ink" aria-live="polite">
              {alertsResult}
            </p>
          )}
        </div>
      </section>

      {stats && (
        <section className="grid grid-cols-3 gap-3">
          <div className="editorial-card p-4 text-center">
            <p className="text-2xl font-bold tabular-nums">{stats.totalUsers}</p>
            <p className="text-xs text-muted">usuários cadastrados</p>
          </div>
          <div className="editorial-card p-4 text-center">
            <p className="text-2xl font-bold tabular-nums">{stats.loginsLast7Days}</p>
            <p className="text-xs text-muted">logins nos últimos 7 dias</p>
          </div>
          <div className="editorial-card p-4 text-center">
            <p className="text-2xl font-bold tabular-nums">{stats.usersWithData}</p>
            <p className="text-xs text-muted">com dados salvos</p>
          </div>
        </section>
      )}

      {loading ? (
        <p className="text-sm text-muted">Carregando usuários...</p>
      ) : error ? (
        <p className="flex items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          <ShieldAlert className="h-4 w-4" />
          {error}
        </p>
      ) : users.length === 0 ? (
        <p className="text-sm text-muted">Nenhum usuário cadastrado ainda.</p>
      ) : (
        <section className="editorial-card overflow-x-auto p-0">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-muted">
                <th className="px-4 py-3 font-medium">E-mail</th>
                <th className="px-4 py-3 font-medium">Cadastro</th>
                <th className="px-4 py-3 font-medium">Último login</th>
                <th className="px-4 py-3 text-center font-medium">Currículo</th>
                <th className="px-4 py-3 text-center font-medium">Adaptações</th>
                <th className="px-4 py-3 text-center font-medium">Cartas</th>
                <th className="px-4 py-3 text-center font-medium">Candidaturas</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <span className="font-medium">{u.email}</span>
                    {u.isAdmin && (
                      <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-strong">
                        dono
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted tabular-nums">{formatDate(u.createdAt)}</td>
                  <td className="px-4 py-3 text-muted tabular-nums">{formatDate(u.lastLoginAt)}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{u.hasResume ? 'Sim' : 'Não'}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{u.adaptedCount}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{u.lettersCount}</td>
                  <td className="px-4 py-3 text-center tabular-nums">{u.applicationsCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
