import { FormEvent, useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Layers, Lock, LogIn, Mail, ShieldCheck, UserPlus } from 'lucide-react';
import {
  authForgotPassword,
  authLogin,
  authRegister,
  authResendCode,
  authResetPassword,
  authVerifyCode,
  type AuthUserClient,
} from '../services/auth';

type Mode = 'login' | 'register' | 'forgot' | 'code' | 'reset';

interface LoginPageProps {
  backendAvailable: boolean;
  onAuthenticated: (user: AuthUserClient, token: string) => void;
  onEnterLocalMode: () => void;
}

export function LoginPage({
  backendAvailable,
  onAuthenticated,
  onEnterLocalMode,
}: LoginPageProps) {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  const submit = async (e: FormEvent, fn: () => Promise<void>) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro inesperado. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogin = (e: FormEvent) =>
    submit(e, async () => {
      const res = await authLogin(email, password);
      setInfo(res.message);
      setMode('code');
      setResendCooldown(60);
    });

  const handleRegister = (e: FormEvent) =>
    submit(e, async () => {
      const res = await authRegister(email, password);
      setInfo(`${res.message} Use o mesmo e-mail e senha na tela de login.`);
      setMode('login');
      setPassword('');
    });

  const handleForgot = (e: FormEvent) =>
    submit(e, async () => {
      const res = await authForgotPassword(email);
      setInfo(res.message);
      setMode('reset');
    });

  const handleVerify = (e: FormEvent) =>
    submit(e, async () => {
      const res = await authVerifyCode(email, code);
      onAuthenticated(res.user, res.token);
    });

  const handleReset = (e: FormEvent) =>
    submit(e, async () => {
      const res = await authResetPassword(email, code, newPassword);
      setInfo(res.message);
      setMode('login');
      setPassword('');
      setNewPassword('');
      setCode('');
    });

  const handleResend = async () => {
    setError('');
    try {
      const res = await authResendCode(email);
      setInfo(res.message);
      setResendCooldown(60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível reenviar o código.');
    }
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setError('');
    setInfo('');
    setCode('');
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4 py-10 text-ink">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-accent to-cyan text-white shadow-lg">
            <Layers className="h-6 w-6" />
          </div>
          <h1 className="mt-3 font-display text-2xl font-bold tracking-tight">
            VagaCerta
          </h1>
          <p className="mt-1 text-sm text-muted">
            Currículos sob medida, gerados para cada vaga.
          </p>
        </div>

        <section className="editorial-card space-y-4 p-6">
          {mode === 'login' && (
            <>
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <LogIn className="h-5 w-5 text-accent" />
                  Entrar na sua conta
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Depois da senha, enviamos um código de 6 dígitos para o seu
                  e-mail. Só com o código você entra.
                </p>
              </div>
              <form onSubmit={handleLogin} className="space-y-3">
                <div>
                  <label htmlFor="login-email" className="mb-1 block text-xs font-medium text-muted">
                    E-mail
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    className="field-input"
                  />
                </div>
                <div>
                  <label htmlFor="login-password" className="mb-1 block text-xs font-medium text-muted">
                    Senha
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Sua senha"
                      className="field-input pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    >
                      {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={busy || !backendAvailable} className="btn-primary w-full">
                  {busy ? 'Enviando código...' : 'Entrar e receber código'}
                </button>
              </form>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-medium text-accent hover:underline"
                >
                  Criar conta
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="font-medium text-accent hover:underline"
                >
                  Esqueci a senha
                </button>
              </div>
            </>
          )}

          {mode === 'register' && (
            <>
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <UserPlus className="h-5 w-5 text-accent" />
                  Criar sua conta
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Um e-mail = uma conta. Sua senha fica guardada só como hash
                  e seus dados nunca se misturam com os de outra pessoa.
                </p>
              </div>
              <form onSubmit={handleRegister} className="space-y-3">
                <div>
                  <label htmlFor="register-email" className="mb-1 block text-xs font-medium text-muted">
                    E-mail
                  </label>
                  <input
                    id="register-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    className="field-input"
                  />
                </div>
                <div>
                  <label htmlFor="register-password" className="mb-1 block text-xs font-medium text-muted">
                    Senha (mínimo 8 caracteres)
                  </label>
                  <div className="relative">
                    <input
                      id="register-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Crie uma senha"
                      className="field-input pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    >
                      {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={busy || !backendAvailable} className="btn-primary w-full">
                  {busy ? 'Criando conta...' : 'Criar conta'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-xs font-medium text-accent hover:underline"
              >
                Já tenho conta — entrar
              </button>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <KeyRound className="h-5 w-5 text-accent" />
                  Esqueci a senha
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Enviamos um código de 6 dígitos para o seu e-mail para você
                  criar uma nova senha.
                </p>
              </div>
              <form onSubmit={handleForgot} className="space-y-3">
                <div>
                  <label htmlFor="forgot-email" className="mb-1 block text-xs font-medium text-muted">
                    E-mail da conta
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="voce@exemplo.com"
                    className="field-input"
                  />
                </div>
                <button type="submit" disabled={busy || !backendAvailable} className="btn-primary w-full">
                  {busy ? 'Enviando...' : 'Enviar código'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-xs font-medium text-accent hover:underline"
              >
                Voltar para o login
              </button>
            </>
          )}

          {mode === 'code' && (
            <>
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <ShieldCheck className="h-5 w-5 text-accent" />
                  Digite o código
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Enviamos um código de 6 dígitos para{' '}
                  <strong className="text-ink">{email}</strong>. Ele vale por
                  10 minutos e só pode ser usado uma vez.
                </p>
              </div>
              <form onSubmit={handleVerify} className="space-y-3">
                <div>
                  <label htmlFor="otp-code" className="mb-1 block text-xs font-medium text-muted">
                    Código de 6 dígitos
                  </label>
                  <input
                    id="otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="field-input text-center text-2xl font-bold tracking-[0.5em]"
                  />
                </div>
                <button type="submit" disabled={busy || code.length !== 6} className="btn-primary w-full">
                  {busy ? 'Verificando...' : 'Confirmar código e entrar'}
                </button>
              </form>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={resendCooldown > 0}
                  className="font-medium text-accent hover:underline disabled:text-muted disabled:no-underline"
                >
                  {resendCooldown > 0
                    ? `Reenviar código em ${resendCooldown}s`
                    : 'Reenviar código'}
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-medium text-accent hover:underline"
                >
                  Voltar
                </button>
              </div>
            </>
          )}

          {mode === 'reset' && (
            <>
              <div>
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <KeyRound className="h-5 w-5 text-accent" />
                  Redefinir a senha
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Digite o código enviado para{' '}
                  <strong className="text-ink">{email}</strong> e a sua nova
                  senha.
                </p>
              </div>
              <form onSubmit={handleReset} className="space-y-3">
                <div>
                  <label htmlFor="reset-code" className="mb-1 block text-xs font-medium text-muted">
                    Código de 6 dígitos
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="field-input text-center text-xl font-bold tracking-[0.4em]"
                  />
                </div>
                <div>
                  <label htmlFor="reset-password" className="mb-1 block text-xs font-medium text-muted">
                    Nova senha (mínimo 8 caracteres)
                  </label>
                  <div className="relative">
                    <input
                      id="reset-password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Nova senha"
                      className="field-input pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((v) => !v)}
                      aria-label={showNewPassword ? 'Ocultar senha' : 'Mostrar senha'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                    >
                      {showNewPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                </div>
                <button type="submit" disabled={busy || code.length !== 6} className="btn-primary w-full">
                  {busy ? 'Redefinindo...' : 'Redefinir senha'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-xs font-medium text-accent hover:underline"
              >
                Voltar para o login
              </button>
            </>
          )}

          {error && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-xs font-medium text-danger">
              {error}
            </p>
          )}
          {info && (
            <p className="rounded-lg bg-success-soft px-3 py-2 text-xs font-medium text-success-strong">
              {info}
            </p>
          )}
        </section>

        {!backendAvailable && (
          <section className="editorial-card space-y-3 border border-warn/40 bg-warn-soft/40 p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Mail className="h-4 w-4 text-warn" />
              Login com código precisa do servidor rodando
            </h2>
            <p className="text-xs leading-relaxed text-muted">
              Esta versão do site está hospedada de forma estática (GitHub
              Pages), sem servidor — por isso o código não pode chegar por
              e-mail aqui. Para receber o código de verdade, rode{' '}
              <code className="rounded bg-card px-1 py-0.5">npm run dev</code>{' '}
              localmente ou implante o servidor (ver README — há um modelo
              gratuito no Render). Sem o servidor, o login com conta não
              funciona e nenhum e-mail é enviado.
            </p>
            <button
              type="button"
              onClick={onEnterLocalMode}
              className="btn-secondary w-full"
            >
              Entrar sem login (modo local)
            </button>
            <p className="text-[11px] text-muted">
              No modo local não há conta: seus dados ficam só neste navegador
              e não são sincronizados nem compartilhados com ninguém.
            </p>
          </section>
        )}

        <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-muted">
          <Lock className="h-3 w-3" />
          Sua senha fica guardada só como hash. O código expira em 10 minutos
          e só vale uma vez.
        </p>
      </div>
    </div>
  );
}
