import { FormEvent, useEffect, useState, type ReactNode } from 'react';
import { Eye, EyeOff, KeyRound, Lock, LogIn, Mail, ShieldCheck, UserPlus } from 'lucide-react';
import logoUrl from '../assets/logo.svg';
import {
  ApiError,
  apiUrl,
  authForgotPassword,
  authLogin,
  authRegister,
  authResendCode,
  authResetPassword,
  authVerifyCode,
  type AuthMode,
  type AuthProvider,
  type AuthUserClient,
} from '../services/auth';
import {
  cloudRequestPasswordReset,
  cloudSignInWithPassword,
  cloudSignUp,
  cloudUpdatePassword,
  supabaseSendCode,
  supabaseVerifyCode,
} from '../services/supabase';
import { LegalModal, type LegalDocId } from '../components/ui/LegalModal';
import { LoginIntro } from '../components/ui/LoginIntro';

type Mode = 'login' | 'register' | 'forgot' | 'code' | 'reset' | 'new-password';

interface LoginPageProps {
  backendAvailable: boolean;
  /** 'supabase' (padrão no GitHub Pages) ou 'backend' (servidor Express local). */
  authMode?: AuthMode;
  passwordRecovery?: boolean;
  onPasswordRecoveryDone?: () => void;
  googleError?: string | null;
  /**
   * Se o login com Google está configurado no servidor. Vem da única
   * consulta ao /api/health feita na abertura (App) — a tela de login
   * não busca /api/auth/google/config separada: o health já traz esse
   * dado (ver src/services/api.ts). null = ainda consultando.
   */
  googleConfigured?: boolean | null;
  onAuthenticated: (user: AuthUserClient, token: string, mode?: AuthMode) => void;
  onEnterLocalMode: () => void;
}

/** Ícone "G" do Google (SVG oficial simplificado, 4 cores). */
function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.1h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.3-2.1 3.7-5.2 3.7-8.6z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5.1L1.3 17.2C3.3 21.2 7.3 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.2 14.3c-.2-.7-.4-1.5-.4-2.3s.1-1.6.4-2.3L1.3 6.8C.5 8.4 0 10.1 0 12s.5 3.6 1.3 5.2l3.9-2.9z"
      />
      <path
        fill="#EA4335"
        d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.8 1.3 6.8l3.9 2.9c.9-2.9 3.6-5 6.8-5z"
      />
    </svg>
  );
}

/**
 * Cabeçalho de cada tela do login: selo colorido + título grande + uma
 * linha explicando onde o usuário está. Cada modo tem cor e texto próprios
 * para ser impossível confundir "entrar" com "criar conta".
 */
function ModeHeader({
  badge,
  badgeClassName,
  icon,
  title,
  description,
}: {
  badge: string;
  badgeClassName: string;
  icon: ReactNode;
  title: string;
  description: ReactNode;
}) {
  return (
    <div>
      <span
        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${badgeClassName}`}
      >
        {badge}
      </span>
      <h2 className="mt-2 flex items-center gap-2 text-xl font-semibold">
        {icon}
        {title}
      </h2>
      <p className="mt-1 text-xs text-muted">{description}</p>
    </div>
  );
}

export function LoginPage({
  backendAvailable,
  authMode = backendAvailable ? 'backend' : 'supabase',
  passwordRecovery = false,
  onPasswordRecoveryDone,
  googleError,
  googleConfigured = null,
  onAuthenticated,
  onEnterLocalMode,
}: LoginPageProps) {
  const isCloudAuth = authMode === 'supabase';
  const [mode, setMode] = useState<Mode>(passwordRecovery ? 'new-password' : 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  // true quando uma requisição já dura mais de 10s: o servidor gratuito
  // do Render leva 50s+ para acordar do sono, então avisamos em vez de
  // deixar o usuário olhando para um botão parado.
  const [slowRequest, setSlowRequest] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  // Depois de uma falha de login no modo nuvem, destaca o botão de
  // criar conta (e-mail sem conta e senha errada são indistinguíveis).
  const [showRegisterHint, setShowRegisterHint] = useState(false);
  // Documento legal aberto no rodapé (null = nenhum): Termos de Uso ou
  // Política de Privacidade, com conteúdo de verdade (ver LegalModal).
  const [legalDoc, setLegalDoc] = useState<LegalDocId | null>(null);
  // Quem envia/verifica o código desta tentativa: 'supabase' (código do
  // Supabase Auth, vale 1 hora) ou 'custom' (código do app, vale 10 min).
  // Vem da resposta do servidor a cada login/reenvio/redefinição.
  const [authProvider, setAuthProvider] = useState<AuthProvider | null>(null);
  const [codeValidityMinutes, setCodeValidityMinutes] = useState(10);

  /** "10 minutos" ou "1 hora" — o prazo certo do código desta tentativa. */
  const validityLabel =
    codeValidityMinutes >= 60
      ? `${Math.round(codeValidityMinutes / 60)} hora${codeValidityMinutes >= 120 ? 's' : ''}`
      : `${codeValidityMinutes} minutos`;

  // Tamanho do código desta tentativa: o projeto no Supabase está com
  // "Email OTP length" = 8 dígitos (2026-12-08), então no caminho do
  // Supabase aceita de 6 a 8 — o usuário digitava só 6 de um código
  // de 8 e o Supabase recusava como expirado. O caminho do app
  // continua com exatamente 6 dígitos.
  const codeMaxLength = authProvider === 'supabase' ? 8 : 6;
  const codeValid = code.length >= 6 && code.length <= codeMaxLength;
  const codeLabel =
    authProvider === 'supabase' ? 'Código do e-mail' : 'Código de 6 dígitos';

  useEffect(() => {
    if (googleError) setError(googleError);
  }, [googleError]);

  useEffect(() => {
    if (passwordRecovery) {
      setMode('new-password');
      setError('');
      setInfo('Link confirmado! Escolha uma nova senha para a sua conta.');
    }
  }, [passwordRecovery]);

  const handleGoogleLogin = () => {
    if (!backendAvailable) {
      setError('O login com Google precisa do servidor rodando.');
      return;
    }
    if (googleConfigured === false) {
      setError(
        'Login com Google ainda não configurado no servidor. O dono do site precisa criar as credenciais do Google (ver README).',
      );
      return;
    }
    window.location.href = apiUrl('/api/auth/google/start');
  };

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setTimeout(() => setResendCooldown((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [resendCooldown]);

  useEffect(() => {
    if (!busy) {
      setSlowRequest(false);
      return;
    }
    const t = setTimeout(() => setSlowRequest(true), 10_000);
    return () => clearTimeout(t);
  }, [busy]);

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

  /**
   * E-mail sem conta: em vez de fingir que um código foi enviado, vai
   * direto para criar a conta, com o e-mail já preenchido.
   */
  const redirectToRegister = () => {
    setPassword('');
    setMode('register');
    setInfo(
      'Não há conta com esse e-mail. Crie sua conta com esse mesmo e-mail.',
    );
  };

  const handleLogin = (e: FormEvent) =>
    submit(e, async () => {
      if (isCloudAuth) {
        try {
          const res = await cloudSignInWithPassword(email, password);
          onAuthenticated(res.user, res.token, 'supabase');
        } catch (err) {
          // No Supabase, e-mail sem conta e senha errada devolvem o
          // mesmo erro genérico (de propósito). Em vez de deixar a
          // pessoa presa, mostramos o caminho: conferir a senha ou
          // criar a conta — contas da versão antiga não vieram
          // automaticamente para esta.
          if (
            err instanceof Error &&
            /incorretos/i.test(err.message)
          ) {
            setShowRegisterHint(true);
            throw new Error(
              'E-mail ou senha incorretos. Se você ainda não criou conta nesta versão do VagaCerta, crie a sua no botão verde abaixo — leva segundos.',
            );
          }
          throw err;
        }
        return;
      }
      try {
        const res = await authLogin(email, password);
        setAuthProvider(res.authProvider ?? 'custom');
        setCodeValidityMinutes(res.codeValidityMinutes ?? 10);
        if (res.authProvider === 'supabase') {
          // O servidor confirmou a senha; o código vem do Supabase Auth.
          await supabaseSendCode(email);
        }
        setInfo(res.message);
        setMode('code');
        setResendCooldown(60);
      } catch (err) {
        // Senha errada continua genérica e fica no login (só o e-mail sem
        // conta é que direciona para o cadastro).
        if (err instanceof ApiError && err.code === 'ACCOUNT_NOT_FOUND') {
          redirectToRegister();
          return;
        }
        throw err;
      }
    });

  const handleRegister = (e: FormEvent) =>
    submit(e, async () => {
      if (isCloudAuth) {
        const res = await cloudSignUp(email, password);
        if (res.user && res.token) {
          onAuthenticated(res.user, res.token, 'supabase');
          return;
        }
        setInfo(res.message);
        setMode('login');
        setPassword('');
        return;
      }
      const res = await authRegister(email, password);
      setInfo(`${res.message} Use o mesmo e-mail e senha na tela de login.`);
      setMode('login');
      setPassword('');
    });

  const handleForgot = (e: FormEvent) =>
    submit(e, async () => {
      if (isCloudAuth) {
        const res = await cloudRequestPasswordReset(email);
        // Fica nesta tela: a mensagem explica o que fazer se o link
        // não chegar, e o botão de criar conta fica logo abaixo.
        setInfo(res.message);
        setShowRegisterHint(true);
        return;
      }
      try {
        const res = await authForgotPassword(email);
        setAuthProvider(res.authProvider ?? 'custom');
        setCodeValidityMinutes(res.codeValidityMinutes ?? 10);
        if (res.authProvider === 'supabase') {
          // O servidor confirmou que a conta existe; o código de
          // redefinição vem do Supabase Auth.
          await supabaseSendCode(email);
        }
        setInfo(res.message);
        setMode('reset');
      } catch (err) {
        if (err instanceof ApiError && err.code === 'ACCOUNT_NOT_FOUND') {
          redirectToRegister();
          return;
        }
        throw err;
      }
    });

  const handleUpdatePassword = (e: FormEvent) =>
    submit(e, async () => {
      await cloudUpdatePassword(newPassword);
      setNewPassword('');
      onPasswordRecoveryDone?.();
    });

  const handleVerify = (e: FormEvent) =>
    submit(e, async () => {
      if (authProvider === 'supabase') {
        // O código é verificado no Supabase Auth; o servidor valida o
        // token devolvido e emite a sessão do app. O código de login
        // vem do signInWithOtp, que se verifica com type 'email'.
        const supabaseToken = await supabaseVerifyCode(email, code, 'email');
        const res = await authVerifyCode(email, '', supabaseToken);
        onAuthenticated(res.user, res.token);
        return;
      }
      const res = await authVerifyCode(email, code);
      onAuthenticated(res.user, res.token);
    });

  const handleReset = (e: FormEvent) =>
    submit(e, async () => {
      if (authProvider === 'supabase') {
        // O código de redefinição se verifica com type 'recovery' —
        // os logs do Auth do projeto mostram os OTPs do fluxo de
        // reset como 'recovery' ("User recovery requested").
        const supabaseToken = await supabaseVerifyCode(email, code, 'recovery');
        const res = await authResetPassword(email, '', newPassword, supabaseToken);
        setInfo(res.message);
        setMode('login');
        setPassword('');
        setNewPassword('');
        setCode('');
        return;
      }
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
      if (res.authProvider === 'supabase') {
        await supabaseSendCode(email);
      }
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
    <div className="min-h-screen bg-bg px-4 py-10 text-ink">
      <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-10 lg:flex-row lg:items-start lg:justify-center lg:gap-12">
        {/* Coluna do login: primeiro no celular (o botão de entrar fica
            visível sem rolar) e à direita no desktop, fixa enquanto a
            apresentação rola. Quem já tem conta entra a 1 toque. */}
        <div className="order-1 w-full max-w-md space-y-5 lg:order-2 lg:sticky lg:top-10">
        <div className="text-center">
          <img
            src={logoUrl}
            alt=""
            aria-hidden="true"
            className="mx-auto h-12 w-12 rounded-2xl object-cover shadow-lg"
          />
          <h1 className="mt-3 font-display text-2xl font-bold tracking-tight">
            VagaCerta
          </h1>
          <p className="mt-1 text-sm text-muted">
            Currículos sob medida, gerados para cada vaga.
          </p>
        </div>

        <section
          key={mode}
          className={`auth-mode-in editorial-card space-y-4 overflow-hidden p-6 ${
            mode === 'register' ? 'border-2 border-success/60' : ''
          }`}
        >
          {mode === 'login' && (
            <>
              <ModeHeader
                badge="Entrar"
                badgeClassName="bg-accent-soft text-accent-strong"
                icon={<LogIn className="h-5 w-5 text-accent" />}
                title="Entrar na sua conta"
                description={
                  isCloudAuth
                    ? 'Entre com seu e-mail e senha. Seus currículos, cartas, candidaturas, vagas salvas e alertas ficam sincronizados na nuvem.'
                    : 'Depois da senha, enviamos um código para o seu e-mail. Só com o código você entra.'
                }
              />
              {!isCloudAuth && (
                <>
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={!backendAvailable}
                    className="btn-secondary flex w-full items-center justify-center gap-2"
                  >
                    <GoogleIcon />
                    Entrar com Google
                  </button>
                  {googleConfigured === false && (
                    <p className="text-center text-[11px] text-muted">
                      Login com Google ainda não configurado no servidor — use
                      e-mail e senha por enquanto.
                    </p>
                  )}
                  <div className="flex items-center gap-3 text-[11px] text-muted">
                    <span className="h-px flex-1 bg-line" />
                    ou entre com e-mail e senha
                    <span className="h-px flex-1 bg-line" />
                  </div>
                </>
              )}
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
                <button type="submit" disabled={busy} className="btn-primary w-full">
                  {busy
                    ? isCloudAuth
                      ? 'Entrando...'
                      : slowRequest
                        ? 'Acordando o servidor…'
                        : 'Enviando código...'
                    : isCloudAuth
                      ? 'Entrar'
                      : 'Entrar e receber código'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className={
                  showRegisterHint
                    ? 'btn-primary w-full !bg-success hover:!bg-success-strong'
                    : 'btn-soft w-full'
                }
              >
                <UserPlus className="h-4 w-4" />
                Não tenho conta — criar a minha
              </button>
              <button
                type="button"
                onClick={() => switchMode('forgot')}
                className="w-full text-center text-xs font-medium text-accent hover:underline"
              >
                Esqueci a senha
              </button>
            </>
          )}

          {mode === 'register' && (
            <>
              <div className="-mx-6 -mt-6 flex items-center gap-3 rounded-t-card bg-gradient-to-r from-success to-success-strong px-6 py-3.5 text-white">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20">
                  <UserPlus className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold leading-tight">
                    Você ainda não tem conta
                  </p>
                  <p className="text-xs leading-tight text-white/90">
                    Crie a sua em segundos — é grátis.
                  </p>
                </div>
                <span className="ml-auto shrink-0 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide">
                  Nova conta
                </span>
              </div>
              <ModeHeader
                badge="Nova conta"
                badgeClassName="bg-success-soft text-success-strong"
                icon={<UserPlus className="h-5 w-5 text-success" />}
                title="Criar sua conta"
                description={
                  isCloudAuth
                    ? 'Um e-mail = uma conta. Você receberá um link de confirmação e seus dados ficam isolados só para você na nuvem.'
                    : 'Um e-mail = uma conta. Sua senha fica guardada só como hash e seus dados nunca se misturam com os de outra pessoa.'
                }
              />
              {!isCloudAuth && (
                <>
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={!backendAvailable}
                    className="btn-secondary flex w-full items-center justify-center gap-2"
                  >
                    <GoogleIcon />
                    Criar conta com Google
                  </button>
                  <div className="flex items-center gap-3 text-[11px] text-muted">
                    <span className="h-px flex-1 bg-line" />
                    ou crie com e-mail e senha
                    <span className="h-px flex-1 bg-line" />
                  </div>
                </>
              )}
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
                <button type="submit" disabled={busy} className="btn-success w-full">
                  {busy
                    ? !isCloudAuth && slowRequest
                      ? 'Acordando o servidor…'
                      : 'Criando conta...'
                    : 'Criar minha conta'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="btn-secondary w-full"
              >
                Já tenho conta — entrar
              </button>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <ModeHeader
                badge="Recuperar senha"
                badgeClassName="bg-warn-soft text-warn"
                icon={<KeyRound className="h-5 w-5 text-warn" />}
                title="Esqueci a senha"
                description={
                  isCloudAuth
                    ? 'Enviamos um link para o seu e-mail para você criar uma nova senha.'
                    : 'Enviamos um código para o seu e-mail para você criar uma nova senha.'
                }
              />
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
                <button type="submit" disabled={busy} className="btn-primary w-full">
                  {busy
                    ? !isCloudAuth && slowRequest
                      ? 'Acordando o servidor…'
                      : 'Enviando...'
                    : isCloudAuth
                      ? 'Enviar link de redefinição'
                      : 'Enviar código'}
                </button>
              </form>
              {isCloudAuth && showRegisterHint && (
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="btn-primary w-full !bg-success hover:!bg-success-strong"
                >
                  <UserPlus className="h-4 w-4" />
                  Não chegou nada — criar minha conta
                </button>
              )}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-center text-xs font-medium text-accent hover:underline"
              >
                Voltar para o login
              </button>
            </>
          )}

          {mode === 'new-password' && (
            <>
              <ModeHeader
                badge="Nova senha"
                badgeClassName="bg-warn-soft text-warn"
                icon={<KeyRound className="h-5 w-5 text-warn" />}
                title="Definir nova senha"
                description="Escolha uma nova senha para continuar acessando sua conta com segurança."
              />
              <form onSubmit={handleUpdatePassword} className="space-y-3">
                <div>
                  <label htmlFor="recovery-password" className="mb-1 block text-xs font-medium text-muted">
                    Nova senha (mínimo 8 caracteres)
                  </label>
                  <div className="relative">
                    <input
                      id="recovery-password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Crie uma nova senha"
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
                <button type="submit" disabled={busy} className="btn-primary w-full">
                  {busy ? 'Salvando senha...' : 'Salvar nova senha e entrar'}
                </button>
              </form>
            </>
          )}

          {mode === 'code' && (
            <>
              <ModeHeader
                badge="Passo 2 de 2 · Código"
                badgeClassName="bg-accent-soft text-accent-strong"
                icon={<ShieldCheck className="h-5 w-5 text-accent" />}
                title="Digite o código"
                description={
                  <>
                    Enviamos um código para{' '}
                    <strong className="text-ink">{email}</strong>. Ele vale por{' '}
                    {validityLabel} e só pode ser usado uma vez.
                    {authProvider === 'supabase' &&
                      ' Digite todos os dígitos do e-mail.'}
                  </>
                }
              />
              <form onSubmit={handleVerify} className="space-y-3">
                <div>
                  <label htmlFor="otp-code" className="mb-1 block text-xs font-medium text-muted">
                    {codeLabel}
                  </label>
                  <input
                    id="otp-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={codeMaxLength}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, codeMaxLength))}
                    placeholder={authProvider === 'supabase' ? '••••••••' : '••••••'}
                    className="field-input text-center text-2xl font-bold tracking-[0.5em]"
                  />
                </div>
                <button type="submit" disabled={busy || !codeValid} className="btn-primary w-full">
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
              <ModeHeader
                badge="Nova senha"
                badgeClassName="bg-warn-soft text-warn"
                icon={<KeyRound className="h-5 w-5 text-warn" />}
                title="Redefinir a senha"
                description={
                  <>
                    Digite o código enviado para{' '}
                    <strong className="text-ink">{email}</strong> (ele vale por{' '}
                    {validityLabel}) e a sua nova senha.
                    {authProvider === 'supabase' &&
                      ' Digite todos os dígitos do e-mail.'}
                  </>
                }
              />
              <form onSubmit={handleReset} className="space-y-3">
                <div>
                  <label htmlFor="reset-code" className="mb-1 block text-xs font-medium text-muted">
                    {codeLabel}
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={codeMaxLength}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, codeMaxLength))}
                    placeholder={authProvider === 'supabase' ? '••••••••' : '••••••'}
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
                <button type="submit" disabled={busy || !codeValid} className="btn-primary w-full">
                  {busy ? 'Redefinindo...' : 'Redefinir senha'}
                </button>
              </form>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full text-center text-xs font-medium text-accent hover:underline"
              >
                Voltar para o login
              </button>
            </>
          )}

          {busy && slowRequest && (
            <p className="rounded-lg bg-info-soft px-3 py-2 text-xs font-medium text-info">
              {isCloudAuth
                ? 'Conectando com o serviço de autenticação… Aguarde mais um instante.'
                : 'O servidor está acordando, pode demorar um pouco… Continue aguardando, ainda estamos tentando.'}
            </p>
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

        {!backendAvailable && mode !== 'new-password' && (
          <section className="editorial-card space-y-2.5 p-4">
            <p className="flex items-center gap-2 text-xs font-medium text-muted">
              <Mail className="h-3.5 w-3.5 shrink-0 text-accent" />
              Quer testar antes de criar conta?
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
              e não são sincronizados com outros dispositivos.
            </p>
          </section>
        )}

        <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-muted">
          <Lock className="h-3 w-3" />
          {isCloudAuth
            ? 'Autenticação segura com Supabase Auth e dados isolados por conta (RLS).'
            : 'Sua senha fica guardada só como hash. O código expira e só vale uma vez.'}
        </p>
        <p className="text-center text-[11px] text-muted">
          Ao criar uma conta, você concorda com os{' '}
          <button
            type="button"
            onClick={() => setLegalDoc('termos')}
            className="font-medium text-accent hover:underline"
          >
            Termos de Uso
          </button>{' '}
          e a{' '}
          <button
            type="button"
            onClick={() => setLegalDoc('privacidade')}
            className="font-medium text-accent hover:underline"
          >
            Política de Privacidade
          </button>
          .
        </p>
        </div>
        {/* Apresentação: depois do login no celular e à esquerda no
            desktop — quem não conhece o site entende o que ganha antes
            de criar a conta, sem nenhuma barreira para quem já tem. */}
        <div className="order-2 w-full max-w-xl lg:order-1 lg:pt-2">
          <LoginIntro />
        </div>
      </div>
      <LegalModal doc={legalDoc} onClose={() => setLegalDoc(null)} />
    </div>
  );
}
