import { Fragment, useState, useEffect, useCallback, useId, useMemo, useRef } from 'react';
import { AlertCircle, ArrowLeft, Loader2, RefreshCw } from 'lucide-react';
import { createAuthAdapter, type GoogleLoginReturn, type GoogleSignup } from '../../services/authService';
import { openProductSession } from '../../services/session';
import { GOOGLE_RETURN_PATH, googleOAuthUrl } from '../../utils/authNavigation';
import { COMPANY_CLASSIFICATION_OPTIONS, formatRegistrationDocument } from '../../utils/companyRegistration';
import { Button } from '@ui/components/button';
import { IsoDateField } from '@ui/components/DateField';
import { Field, Input, PasswordInput, Select, ToggleGroup, inputBase } from '@ui/components/form';
import { TermosModal } from './TermosModal';
import { TendersRegistrationForm } from './TendersRegistrationForm';
import './tendersAuthControls.css';
import { isValidCnpj } from '@ui/utils/brazilDocuments';
import type { StoredSessionUser } from '@ui/auth/session';

type Mode = 'login' | 'register' | 'forgot' | 'verify' | 'reset';

interface LoginPageProps {
  initialMode?: Mode;
  initialError?: string;
  googleCompletion?: GoogleLoginReturn['completion'];
  tone?: 'dark' | 'light';
  context?: 'tenders';
}

function GoogleButton({ loading, disabled, onClick, tenders }: { loading: boolean; disabled: boolean; onClick: () => void; tenders?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      className={`site-neon-google-button flex w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 active:bg-slate-100 transition disabled:opacity-50 ${tenders ? 'tenders-auth-button tenders-auth-google' : ''}`}
    >
      {loading ? (
        <Loader2 size={18} className="animate-spin text-slate-400" />
      ) : (
        <svg width="18" height="18" viewBox="0 0 48 48" fill="none" aria-hidden="true">
          <path d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.1 7.9 3l5.7-5.7C34.5 6.5 29.5 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.5-.4-3.5z" fill="#FFC107"/>
          <path d="M6.3 14.7l6.6 4.8C14.7 16.1 19 13 24 13c3.1 0 5.8 1.1 7.9 3l5.7-5.7C34.5 7.5 29.5 5 24 5 16.2 5 9.4 9 6.3 14.7z" fill="#FF3D00"/>
          <path d="M24 44c5.3 0 10.1-2 13.7-5.2l-6.3-5.4C29.5 35.2 26.9 36 24 36c-5.2 0-9.6-3.3-11.3-8H6.3C9.4 35.1 16.2 39 24 39V44z" fill="#4CAF50"/>
          <path d="M43.6 20.5H42V20H24v8h11.3c-.8 2.3-2.3 4.3-4.2 5.7l6.3 5.4C41 36.3 44 30.7 44 24c0-1.2-.1-2.5-.4-3.5z" fill="#1976D2"/>
        </svg>
      )}
      {loading ? 'Autenticando...' : 'Continuar com Google'}
    </button>
  );
}

function Divider() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-px bg-slate-200 dark:bg-[rgba(14,196,216,0.18)]" />
      <span className="text-xs font-medium text-slate-400 dark:text-site-textMuted">ou</span>
      <div className="flex-1 h-px bg-slate-200 dark:bg-[rgba(14,196,216,0.18)]" />
    </div>
  );
}

/** `context="tenders"`: login do módulo de Licitações, com título próprio; o cadastro já nasce com o teste do módulo. */
export function LoginPage({ initialMode = 'login', initialError = '', googleCompletion, tone = 'dark', context }: LoginPageProps) {
  const isTendersLogin = context === 'tenders';
  const solution = isTendersLogin ? 'tenders' : 'finance';
  const auth = useMemo(() => createAuthAdapter(solution), [solution]);
  const signInInProgress = useRef(Boolean(googleCompletion));
  const isMounted = useRef(true);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(Boolean(googleCompletion));
  const [error, setError] = useState(initialError);
  const [loginFieldErrors, setLoginFieldErrors] = useState({ document: '', password: '' });
  const [googleSignup, setGoogleSignup] = useState<GoogleSignup | null>(null);
  const [success, setSuccess] = useState('');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [resendingCode, setResendingCode] = useState(false);
  const [verifiedCode, setVerifiedCode] = useState('');
  const [termosAceitos, setTermosAceitos] = useState(false);
  const [modalTermos, setModalTermos] = useState<'termos' | 'privacidade' | null>(null);
  const [registerTipo, setRegisterTipo] = useState<'pessoal' | 'empresa'>('pessoal');
  const [registerDocumento, setRegisterDocumento] = useState('');
  const isRegisterCnpj = registerTipo === 'empresa';
  const headingRef = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const documentId = `${id}-login-document`;
  const passwordId = `${id}-login-password`;

  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  useEffect(() => {
    if (isTendersLogin && (mode === 'login' || mode === 'register')) {
      headingRef.current?.focus();
    }
  }, [isTendersLogin, mode]);

  const saveSession = useCallback((token: string, user: StoredSessionUser) => {
    if (!isMounted.current) return;
    openProductSession(solution, token, user);
  }, [solution]);

  // Trocar PF↔PJ reformata o que já foi digitado (CPF tem 11 dígitos, CNPJ
  // 14 — o excedente é descartado pelo próprio formatador).
  const handleRegisterTipoChange = (novoTipo: 'pessoal' | 'empresa') => {
    setRegisterTipo(novoTipo);
    setRegisterDocumento((atual) => formatRegistrationDocument(atual, novoTipo));
  };

  useEffect(() => {
    if (!googleCompletion) return;
    let active = true;
    const showError = (message: string) => {
      if (!active) return;
      signInInProgress.current = false;
      setGoogleLoading(false);
      setError(message);
    };
    void googleCompletion.then((result) => {
      if (!active) return;
      if ('error' in result) showError(result.error);
      else if ('signup' in result) {
        // E-mail do Google sem conta: segue para o cadastro da empresa (CNPJ, Receita e teste de 15 dias).
        signInInProgress.current = false;
        setGoogleLoading(false);
        setError('');
        setGoogleSignup(result.signup);
        setMode('register');
      } else saveSession(result.session.token, result.session.usuario);
    }).catch(() => showError('Não foi possível abrir sua sessão. Tente entrar novamente.'));
    return () => { active = false; };
  }, [googleCompletion, saveSession]);

  const handleGoogleClick = () => {
    if (loading || signInInProgress.current) return;
    const redirectUri = window.location.origin + GOOGLE_RETURN_PATH;
    try {
      const address = googleOAuthUrl(solution, redirectUri, import.meta.env.VITE_GOOGLE_CLIENT_ID as string);
      signInInProgress.current = true;
      setGoogleLoading(true);
      performance.mark('site-google-sign-in');
      window.location.assign(address);
    } catch {
      signInInProgress.current = false;
      setGoogleLoading(false);
      setError('Não foi possível iniciar a entrada com Google. Tente novamente.');
    }
  };

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (signInInProgress.current) return;
    signInInProgress.current = true;
    performance.mark('site-password-sign-in');
    setError(''); setLoading(true);
    setLoginFieldErrors({ document: '', password: '' });
    const fd = new FormData(e.currentTarget);
    try {
      const { token, usuario } = await auth.login(fd.get(isTendersLogin ? 'email' : 'documento') as string, fd.get('senha') as string);
      saveSession(token, usuario);
    } catch (err) {
      signInInProgress.current = false;
      setLoading(false);
      const message = err instanceof Error ? err.message : 'Erro ao entrar';
      if (isTendersLogin && message === 'Senha incorreta') {
        setLoginFieldErrors({ document: '', password: message });
      } else if (isTendersLogin && (message === 'E-mail não cadastrado' || message === 'Entre com o e-mail cadastrado.')) {
        setLoginFieldErrors({ document: message, password: '' });
      } else {
        setError(message);
      }
    }
  };

  const handleRegister = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!termosAceitos) { setError('Você precisa aceitar os Termos de Uso e a Política de Privacidade para criar uma conta.'); return; }
    const fd = new FormData(e.currentTarget);
    const documento = fd.get('documento') as string;
    if (isRegisterCnpj && !isValidCnpj(documento)) { setError('CNPJ inválido'); return; }
    setError(''); setLoading(true);
    try {
      // Com CNPJ, o login é a própria empresa: só os dados dela, e-mail e senha.
      const { token, usuario } = isRegisterCnpj
        ? await auth.registerCompany({
          documento,
          razaoSocial: (fd.get('razao_social') as string).trim(),
          nomeFantasia: (fd.get('nome_fantasia') as string).trim() || undefined,
          enquadramento: (fd.get('enquadramento') as string) || undefined,
          dataAbertura: (fd.get('data_abertura') as string) || undefined,
          email: fd.get('email') as string,
          senha: fd.get('senha') as string,
        })
        : await auth.registerPersonal({
          nome: fd.get('nome') as string,
          sobrenome: (fd.get('sobrenome') as string) || undefined,
          documento,
          email: fd.get('email') as string,
          senha: fd.get('senha') as string,
          telefone: (fd.get('telefone') as string) || undefined,
          dataNascimento: (fd.get('data_nascimento') as string) || undefined,
        });
      saveSession(token, usuario);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cadastrar');
    } finally { setLoading(false); }
  };

  const handleForgot = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(''); setLoading(true);
    const fd = new FormData(e.currentTarget);
    const email = fd.get('email') as string;
    try {
      const r = await auth.forgotPassword(email);
      setRecoveryEmail(email);
      setSuccess(r.message);
      setMode('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao solicitar recuperação');
    } finally { setLoading(false); }
  };

  // Pede um código novo para o mesmo e-mail (o anterior deixa de valer) e continua na tela do código.
  const handleResendCode = async () => {
    setError(''); setSuccess(''); setResendingCode(true);
    try {
      await auth.forgotPassword(recoveryEmail);
      setSuccess(`Código reenviado para ${recoveryEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível reenviar o código');
    } finally { setResendingCode(false); }
  };

  const changeRecoveryEmail = () => { setMode('forgot'); setError(''); setSuccess(''); };

  const handleVerify = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(''); setLoading(true);
    const fd = new FormData(e.currentTarget);
    try {
      const codigo = fd.get('codigo') as string;
      await auth.verifyRecoveryCode(recoveryEmail, codigo);
      setVerifiedCode(codigo);
      setMode('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código inválido ou expirado');
    } finally { setLoading(false); }
  };

  const handleReset = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(''); setLoading(true);
    const fd = new FormData(e.currentTarget);
    const nova = fd.get('nova_senha') as string;
    const confirma = fd.get('confirma_senha') as string;
    if (nova !== confirma) { setError('As senhas não coincidem'); setLoading(false); return; }
    try {
      await auth.resetPassword(recoveryEmail, verifiedCode, nova);
      setSuccess('Senha redefinida com sucesso!');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao redefinir senha');
    } finally { setLoading(false); }
  };

  const backToLogin = () => {
    setMode('login');
    setError('');
    setSuccess('');
    setLoginFieldErrors({ document: '', password: '' });
    setGoogleSignup(null);
  };

  const documentoField = (
    <Field label={isRegisterCnpj ? 'CNPJ' : 'CPF'}>
      <Input
        name="documento"
        required
        inputMode="numeric"
        maxLength={18}
        value={registerDocumento}
        onChange={(e) => setRegisterDocumento(formatRegistrationDocument(e.target.value, isRegisterCnpj ? 'empresa' : 'pessoal'))}
      />
    </Field>
  );

  const textButtonClass = tone === 'light' ? 'site-neon-light-text-button' : 'site-neon-text-button';
  const submitButtonClass = tone === 'light' ? 'site-neon-light-button' : 'site-neon-button';
  const tendersControl = isTendersLogin && (mode === 'login' || mode === 'register');
  const loginLinkClass = isTendersLogin ? 'tenders-auth-link' : `${textButtonClass} text-sm text-slate-500 hover:text-brand-600 dark:text-site-textMuted dark:hover:text-site-accent transition-colors`;

  return (
    <div className={tendersControl ? 'tenders-auth-controls' : undefined}>
      <p className="text-xs font-semibold uppercase tracking-wide text-brand-600 dark:text-site-accent">Acesso</p>

      {mode === 'login'    && <h2 ref={headingRef} tabIndex={isTendersLogin ? -1 : undefined} className="mt-1 text-2xl font-bold text-slate-950 dark:text-site-text">{isTendersLogin ? 'Entrar em Licitações' : 'Entrar no painel'}</h2>}
      {mode === 'register' && <h2 ref={headingRef} tabIndex={isTendersLogin ? -1 : undefined} className="mt-1 text-2xl font-bold text-slate-950 dark:text-site-text">{isTendersLogin ? 'Criar conta em Licitações' : 'Criar conta'}</h2>}
      {mode === 'register' && isTendersLogin && (
        <p className="mt-1 text-sm text-slate-500 dark:text-site-textSub">15 dias grátis, sem cartão de crédito.</p>
      )}
      {mode === 'forgot'   && <h2 className="mt-1 text-2xl font-bold text-slate-950 dark:text-site-text">Recuperar senha</h2>}
      {mode === 'verify'   && <h2 className="mt-1 text-2xl font-bold text-slate-950 dark:text-site-text">Verificar código</h2>}
      {mode === 'reset'    && <h2 className="mt-1 text-2xl font-bold text-slate-950 dark:text-site-text">Nova senha</h2>}

      {error && (
        <div role={isTendersLogin ? 'alert' : undefined} className="mt-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-900/20 dark:text-red-300">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <p>{error}</p>
        </div>
      )}
      {success && !error && (
        <div className="mt-3 rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-sm text-green-700 dark:border-green-500/30 dark:bg-green-900/20 dark:text-green-300">
          {success}
        </div>
      )}

      {/* LOGIN */}
      {mode === 'login' && (
        <div className="mt-4 grid gap-3">
          <form className={isTendersLogin ? 'grid gap-4' : 'grid gap-3'} onSubmit={handleLogin}>
            <Field label={isTendersLogin ? 'E-mail' : 'CPF, CNPJ ou e-mail'} htmlFor={isTendersLogin ? documentId : undefined} error={loginFieldErrors.document}>
              <Input id={isTendersLogin ? documentId : undefined} name={isTendersLogin ? 'email' : 'documento'}
                type={isTendersLogin ? 'email' : undefined} autoComplete="username" required
                className={isTendersLogin ? 'tenders-auth-input' : undefined}
                aria-invalid={loginFieldErrors.document ? true : undefined}
                aria-describedby={loginFieldErrors.document ? `${documentId}-error` : undefined}
                onInvalid={isTendersLogin ? () => setLoginFieldErrors((fields) => ({ ...fields, document: 'Informe um e-mail válido.' })) : undefined}
                onChange={isTendersLogin ? () => setLoginFieldErrors((fields) => fields.document ? { ...fields, document: '' } : fields) : undefined} />
            </Field>
            <Field label="Senha" htmlFor={isTendersLogin ? passwordId : undefined} error={loginFieldErrors.password}>
              <PasswordInput id={isTendersLogin ? passwordId : undefined} name="senha" autoComplete="current-password" required
                className={isTendersLogin ? 'tenders-auth-input tenders-auth-input-with-icon' : undefined}
                toggleClassName={isTendersLogin ? 'tenders-auth-input-action' : undefined}
                aria-invalid={loginFieldErrors.password ? true : undefined}
                aria-describedby={loginFieldErrors.password ? `${passwordId}-error` : undefined}
                onInvalid={isTendersLogin ? () => setLoginFieldErrors((fields) => ({ ...fields, password: 'Informe a senha.' })) : undefined}
                onChange={isTendersLogin ? () => setLoginFieldErrors((fields) => fields.password ? { ...fields, password: '' } : fields) : undefined} />
            </Field>
            <Button type="submit" disabled={loading || googleLoading} className={`${submitButtonClass} w-full justify-center ${isTendersLogin ? 'tenders-auth-button' : ''}`}>
              {loading ? 'Entrando...' : 'Entrar'}
            </Button>
            <div className={isTendersLogin ? 'tenders-auth-links tenders-auth-login-links' : 'flex items-center justify-between'}>
              <button type="button" disabled={loading || googleLoading} onClick={() => { setMode('register'); setError(''); }} className={loginLinkClass}>
                Criar nova conta
              </button>
              <button type="button" disabled={loading || googleLoading} onClick={() => { setMode('forgot'); setError(''); }} className={`${loginLinkClass} ml-auto`}>
                Esqueci minha senha
              </button>
            </div>
          </form>
          <Divider />
          <GoogleButton loading={googleLoading} disabled={loading} onClick={handleGoogleClick} tenders={isTendersLogin} />
        </div>
      )}

      {/* REGISTER */}
      {mode === 'register' && isTendersLogin && (
        <div className="mt-4 grid gap-4">
          <TendersRegistrationForm
            key={googleSignup ? 'google' : 'email'}
            submitClassName={submitButtonClass}
            google={googleSignup ?? undefined}
            onRegister={async (input) => {
              const { token, usuario } = googleSignup
                ? await auth.registerCompanyWithGoogle(googleSignup.signupToken, input)
                : await auth.registerCompany(input);
              if (isMounted.current) openProductSession('tenders', token, usuario, false, true);
            }}
            onLogin={backToLogin}
            onTerms={setModalTermos}
          />
          {!googleSignup && (<>
            <Divider />
            <GoogleButton loading={googleLoading} disabled={loading} onClick={handleGoogleClick} tenders />
          </>)}
        </div>
      )}

      {mode === 'register' && !isTendersLogin && (
        <div className="mt-4 grid gap-3">
          <form className="grid gap-3" onSubmit={handleRegister}>
            <ToggleGroup
              value={registerTipo}
              onChange={(v) => handleRegisterTipoChange(v as 'pessoal' | 'empresa')}
              options={[
                { value: 'pessoal', label: 'Pessoa Física' },
                { value: 'empresa', label: 'Pessoa Jurídica' },
              ]}
            />
            {/* Chave por tipo: ao trocar PF/PJ, um campo do outro tipo que caia
                na mesma posição não herda o que foi digitado. */}
            {isRegisterCnpj ? (
              <Fragment key="empresa">
                <Field label="Razão social">
                  <Input name="razao_social" required maxLength={150} placeholder="Ex: Empresa ABC Ltda." />
                </Field>
                <Field label="Nome fantasia">
                  <Input name="nome_fantasia" maxLength={150} placeholder="Ex: ABC Stores" />
                </Field>
                {documentoField}
                <Field label="Enquadramento">
                  <Select name="enquadramento" defaultValue="">
                    <option value="">Selecione...</option>
                    {COMPANY_CLASSIFICATION_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label} — {option.description}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Data de abertura da empresa">
                  <IsoDateField name="data_abertura" label="Data de abertura da empresa" inputClassName={inputBase} height={32} />
                </Field>
              </Fragment>
            ) : (
              <Fragment key="pessoal">
                <Field label="Nome"><Input name="nome" required /></Field>
                <Field label="Sobrenome"><Input name="sobrenome" /></Field>
                {documentoField}
                <Field label="Data de nascimento">
                  <IsoDateField name="data_nascimento" label="Data de nascimento" inputClassName={inputBase} height={32} />
                </Field>
                <Field label="Telefone">
                  <Input name="telefone" placeholder="(00) 00000-0000" />
                </Field>
              </Fragment>
            )}
            <Field label="Email"><Input name="email" type="email" required /></Field>
            <Field label="Senha">
              <PasswordInput name="senha" required minLength={isRegisterCnpj ? 8 : undefined} />
            </Field>

            <label className="flex items-start gap-2.5 cursor-pointer rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[rgba(14,196,216,0.15)] dark:bg-[rgba(14,196,216,0.04)]">
              <input
                type="checkbox"
                checked={termosAceitos}
                onChange={(e) => { setTermosAceitos(e.target.checked); setError(''); }}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600 dark:accent-site-accent"
              />
              <span className="text-xs text-slate-600 leading-relaxed dark:text-site-textSub">
                Li e aceito os{' '}
                <button type="button" onClick={() => setModalTermos('termos')} className={`${textButtonClass} font-semibold text-brand-600 underline underline-offset-2 hover:text-brand-700 dark:text-site-accent dark:hover:opacity-80`}>
                  Termos de Uso
                </button>
                {' '}e a{' '}
                <button type="button" onClick={() => setModalTermos('privacidade')} className={`${textButtonClass} font-semibold text-brand-600 underline underline-offset-2 hover:text-brand-700 dark:text-site-accent dark:hover:opacity-80`}>
                  Política de Privacidade
                </button>
                , incluindo o tratamento de dados conforme a LGPD.
              </span>
            </label>

            <Button type="submit" disabled={loading || !termosAceitos} className={`${submitButtonClass} w-full justify-center`}>
              {loading ? 'Criando conta...' : 'Criar conta'}
            </Button>
            <button type="button" onClick={backToLogin} className={`${textButtonClass} flex items-center justify-center gap-1.5 text-sm text-slate-500 hover:text-brand-600 dark:text-site-textMuted dark:hover:text-site-accent transition-colors`}>
              <ArrowLeft size={14} /> Voltar para o login
            </button>
          </form>
          <Divider />
          <GoogleButton loading={googleLoading} disabled={loading} onClick={handleGoogleClick} />
        </div>
      )}

      {/* FORGOT PASSWORD */}
      {mode === 'forgot' && (
        <form className="mt-4 grid gap-3" onSubmit={handleForgot}>
          <p className="text-sm text-slate-500 dark:text-site-textSub">Informe o e-mail cadastrado e enviaremos um código de recuperação.</p>
          <Field label="E-mail cadastrado">
            <Input name="email" type="email" required placeholder="seu@email.com" />
          </Field>
          <Button type="submit" disabled={loading} className={`${submitButtonClass} w-full justify-center`}>
            {loading ? 'Enviando...' : 'Enviar código'}
          </Button>
          <button type="button" onClick={backToLogin} className={`${textButtonClass} flex items-center justify-center gap-1.5 text-sm text-slate-500 hover:text-brand-600 dark:text-site-textMuted dark:hover:text-site-accent transition-colors`}>
            <ArrowLeft size={14} /> Voltar para o login
          </button>
        </form>
      )}

      {/* VERIFY CODE */}
      {mode === 'verify' && (
        <form className="mt-4 grid gap-3" onSubmit={handleVerify}>
          <p className="text-sm text-slate-500 dark:text-site-textSub">
            Digite o código de 6 dígitos enviado para <strong className="dark:text-site-text">{recoveryEmail}</strong>.
            <br /><span className="text-xs text-slate-400 dark:text-site-textMuted">Válido por 15 minutos.</span>
          </p>
          <Field label="Código de recuperação">
            <Input name="codigo" maxLength={6} placeholder="000000" className="text-center text-2xl tracking-widest font-mono" required />
          </Field>
          <Button type="submit" disabled={loading} className={`${submitButtonClass} w-full justify-center`}>
            {loading ? 'Verificando...' : 'Verificar código'}
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={changeRecoveryEmail} className={`${textButtonClass} flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand-600 dark:text-site-textMuted dark:hover:text-site-accent transition-colors`}>
              <ArrowLeft size={14} /> Trocar e-mail
            </button>
            <button type="button" onClick={handleResendCode} disabled={loading || resendingCode} className={`${textButtonClass} flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand-600 disabled:opacity-60 dark:text-site-textMuted dark:hover:text-site-accent transition-colors`}>
              <RefreshCw size={14} className={resendingCode ? 'animate-spin' : ''} /> {resendingCode ? 'Reenviando...' : 'Reenviar código'}
            </button>
          </div>
        </form>
      )}

      {/* RESET PASSWORD */}
      {mode === 'reset' && (
        <form className="mt-4 grid gap-3" onSubmit={handleReset}>
          <p className="text-sm text-slate-500 dark:text-site-textSub">Escolha uma nova senha com pelo menos 8 caracteres.</p>
          <Field label="Nova senha">
            <PasswordInput name="nova_senha" required minLength={8} placeholder="••••••••" />
          </Field>
          <Field label="Confirmar senha">
            <PasswordInput name="confirma_senha" required minLength={8} placeholder="••••••••" />
          </Field>
          <Button type="submit" disabled={loading} className={`${submitButtonClass} w-full justify-center`}>
            {loading ? 'Salvando...' : 'Redefinir senha'}
          </Button>
        </form>
      )}

      <TermosModal
        open={modalTermos !== null}
        tipo={modalTermos ?? 'termos'}
        onClose={() => setModalTermos(null)}
      />
    </div>
  );
}
