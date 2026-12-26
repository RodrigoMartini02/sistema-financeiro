import { useId, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, Loader2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { DateField } from '@ui/components/DateField';
import { Field, Input, PasswordInput } from '@ui/components/form';
import { isValidCnpj } from '@ui/utils/brazilDocuments';
import { brDateToIso, getLocalTodayIso, isoToBrDate } from '@ui/utils/date';
import { lookupRegistrationCompany, type CompanyRegistrationInput } from '../../services/authService';
import { companyDraftForDocument, formatRegistrationDocument, type CompanyDraft } from '../../utils/companyRegistration';

const MIN_PASSWORD_LENGTH = 8;
const MAX_COMPANY_NAME_LENGTH = 150;
const MAX_OWNER_NAME_LENGTH = 255;

interface Props {
  submitClassName: string;
  onRegister: (input: CompanyRegistrationInput) => Promise<void>;
  onLogin: () => void;
  onTerms: (type: 'termos' | 'privacidade') => void;
  /** Cadastro que veio do Google: o e-mail de login é o da conta Google e a senha fica para depois. */
  google?: { email: string; name: string | null };
}

function fieldErrorProps(id: string, error: string) {
  return {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  } as const;
}

export function TendersRegistrationForm({ submitClassName, onRegister, onLogin, onTerms, google }: Props) {
  const id = useId();
  const cnpjId = `${id}-cnpj`;
  const companyId = `${id}-company`;
  const tradeId = `${id}-trade`;
  const dateId = `${id}-date`;
  const ownerId = `${id}-owner`;
  const emailId = `${id}-email`;
  const passwordId = `${id}-password`;
  const termsId = `${id}-terms`;
  const passwordHelpId = `${passwordId}-help`;

  const [documento, setDocumento] = useState('');
  const [companyDraft, setCompanyDraft] = useState<CompanyDraft>({});
  const [ownerName, setOwnerName] = useState(google?.name?.slice(0, MAX_OWNER_NAME_LENGTH) ?? '');
  const [{ value: email, valid: validEmail }, setEmail] = useState({ value: '', valid: false });
  const [password, setPassword] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState<{ message: string; documento: string; email: string } | null>(null);

  const digits = documento.replace(/\D/g, '');
  const validCnpj = isValidCnpj(digits);
  const lookup = useQuery({
    queryKey: ['registration-company', validCnpj ? digits : null],
    queryFn: ({ signal }) => lookupRegistrationCompany(digits, signal),
    enabled: validCnpj,
    retry: false,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const legalName = companyDraft.legalName ?? lookup.data?.legalName.slice(0, MAX_COMPANY_NAME_LENGTH) ?? '';
  const tradeName = companyDraft.tradeName ?? lookup.data?.tradeName?.slice(0, MAX_COMPANY_NAME_LENGTH) ?? '';
  const openingDate = companyDraft.openingDate ?? (lookup.data?.openingDate ? isoToBrDate(lookup.data.openingDate) : '');
  const openingDateIso = brDateToIso(openingDate);

  const longEnough = [...password].length >= MIN_PASSWORD_LENGTH;
  const hasLetter = /\p{L}/u.test(password);
  const hasNumber = /\p{N}/u.test(password);
  const strength = password ? 1 + Number(longEnough && (hasLetter || hasNumber)) + Number(longEnough && hasLetter && hasNumber) : 0;
  const strengthLabel = ['Ainda sem senha', 'Fraca', 'Média', 'Forte'][strength];

  const duplicateCnpj = submissionError?.message === 'Este CNPJ já está cadastrado';
  const duplicateEmail = submissionError?.message === 'Este e-mail já está cadastrado';
  const cnpjTaken = duplicateCnpj && submissionError.documento === digits;
  const emailTaken = duplicateEmail && submissionError.email === email;
  const cnpjError = cnpjTaken ? 'Este CNPJ já tem conta.' : !validCnpj && (digits.length === 14 || (digits.length > 0 && touched[cnpjId]))
    ? 'Informe um CNPJ válido de 14 dígitos.'
    : '';
  const companyError = touched[companyId] && legalName && !legalName.trim() ? 'Informe a razão social.' : '';
  const dateError = touched[dateId] && openingDate && !openingDateIso ? 'Informe uma data válida no formato dd/mm/aaaa.' : '';
  const emailError = emailTaken ? submissionError.message : touched[emailId] && email && !validEmail ? 'Informe um e-mail válido.' : '';
  const passwordError = touched[passwordId] && password && !longEnough ? 'A senha precisa de pelo menos 8 caracteres.' : '';
  // No cadastro pelo Google o campo de e-mail não aparece: o e-mail repetido vira o aviso geral.
  const globalError = submissionError && !duplicateCnpj && (google || !duplicateEmail) ? submissionError.message : '';
  const loginReady = google ? true : validEmail && !emailTaken && longEnough;
  const canSubmit = validCnpj && !cnpjTaken && Boolean(legalName.trim()) && (!openingDate || Boolean(openingDateIso))
    && Boolean(ownerName.trim()) && loginReady && accepted;

  const markTouched = (field: string) => setTouched((current) => current[field] ? current : { ...current, [field]: true });

  function changeDocument(value: string) {
    const formatted = formatRegistrationDocument(value, 'empresa');
    setDocumento(formatted);
    setCompanyDraft((draft) => companyDraftForDocument(draft, formatted));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || submitting) return;
    setSubmitting(true);
    setSubmissionError(null);
    try {
      await onRegister({
        documento,
        razaoSocial: legalName.trim(),
        nomeFantasia: tradeName.trim() || undefined,
        ownerName: ownerName.trim(),
        dataAbertura: openingDateIso || undefined,
        email: google?.email ?? email,
        senha: google ? '' : password,
      });
    } catch (error) {
      setSubmissionError({
        message: error instanceof Error ? error.message : 'Erro ao cadastrar',
        documento: digits,
        email,
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={submit}>
      <Field label="CNPJ" htmlFor={cnpjId} error={cnpjError} required>
        <div className="relative">
          <Input id={cnpjId} name="documento" autoComplete="off" required inputMode="numeric" maxLength={18}
            className="tenders-auth-input tenders-auth-input-with-icon" placeholder="Ex.: 00.000.000/0000-00" value={documento}
            onChange={(event) => changeDocument(event.target.value)}
            onBlur={() => markTouched(cnpjId)} {...fieldErrorProps(cnpjId, cnpjError)} />
          {lookup.isFetching && <Loader2 size={16} className="tenders-auth-spinner animate-spin" aria-hidden="true" />}
        </div>
      </Field>
      {(lookup.isFetching || lookup.isError) && (
        <p role="status" className="tenders-auth-feedback">
          {lookup.isFetching ? 'Consultando dados públicos do CNPJ…' : 'Não foi possível consultar o CNPJ. Você pode preencher os dados manualmente.'}
        </p>
      )}
      {lookup.data && !cnpjTaken && (
        <p role="status" className="tenders-auth-feedback">
          Conferimos o CNPJ. Ao abrir a empresa, você verá também o endereço, as atividades e os sócios disponíveis na Receita.
        </p>
      )}
      {cnpjTaken && (
        <button type="button" onClick={() => onLogin()} className="tenders-auth-link justify-self-start">
          Entrar?
        </button>
      )}
      <Field label="Razão social" htmlFor={companyId} error={companyError} required>
        <Input id={companyId} name="razao_social" autoComplete="organization" required maxLength={MAX_COMPANY_NAME_LENGTH}
          className="tenders-auth-input" placeholder="Ex.: Empresa ABC Ltda." value={legalName}
          onChange={(event) => {
            const legalName = event.target.value;
            setCompanyDraft((draft) => ({ ...draft, legalName }));
          }} onBlur={() => markTouched(companyId)}
          {...fieldErrorProps(companyId, companyError)} />
      </Field>
      <Field label="Nome fantasia" htmlFor={tradeId}>
        <Input id={tradeId} name="nome_fantasia" autoComplete="off" maxLength={MAX_COMPANY_NAME_LENGTH}
          className="tenders-auth-input" placeholder="Ex.: ABC Sistemas" value={tradeName}
          onChange={(event) => {
            const tradeName = event.target.value;
            setCompanyDraft((draft) => ({ ...draft, tradeName }));
          }} />
      </Field>
      <Field label="Data de abertura da empresa" htmlFor={dateId} error={dateError}>
        <DateField id={dateId} label="Data de abertura da empresa" todayIso={getLocalTodayIso()}
          inputClassName="tenders-auth-input tenders-auth-input-with-icon" calendarButtonClassName="tenders-auth-input-action"
          value={openingDate} onChange={(openingDate) => setCompanyDraft((draft) => ({ ...draft, openingDate }))}
          onCommit={() => markTouched(dateId)} completeOnBlur={false}
          invalid={Boolean(dateError)} aria-describedby={dateError ? `${dateId}-error` : undefined} />
      </Field>
      <Field label="Nome completo do responsável pela conta" htmlFor={ownerId} required>
        <Input id={ownerId} name="nome_responsavel" autoComplete="name" required maxLength={MAX_OWNER_NAME_LENGTH}
          className="tenders-auth-input" value={ownerName} onChange={(event) => setOwnerName(event.target.value)} />
      </Field>
      {google ? (
        <p role="status" className="tenders-auth-feedback">
          Você vai entrar com a conta Google <strong>{google.email}</strong>. A senha é opcional: crie uma depois em Meus dados, se quiser.
        </p>
      ) : (<>
      <Field label="E-mail de login" htmlFor={emailId} error={emailError} required>
        <Input id={emailId} name="email" type="email" autoComplete="email" required className="tenders-auth-input"
          value={email} onChange={(event) => {
            const { value, validity } = event.currentTarget;
            setEmail({ value, valid: validity.valid && value.split('@')[1]?.includes('.') === true });
          }} onBlur={() => markTouched(emailId)}
          {...fieldErrorProps(emailId, emailError)} />
      </Field>
      <Field label="Senha" htmlFor={passwordId} error={passwordError} required>
        <PasswordInput id={passwordId} name="senha" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH}
          className="tenders-auth-input tenders-auth-input-with-icon" toggleClassName="tenders-auth-input-action"
          value={password} onChange={(event) => setPassword(event.target.value)} onBlur={() => markTouched(passwordId)}
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={passwordError ? `${passwordHelpId} ${passwordId}-error` : passwordHelpId} />
        <div id={passwordHelpId} className="tenders-auth-password-help">
          <ul>
            {[
              { label: 'Pelo menos 8 caracteres', met: longEnough },
              { label: 'Uma letra (recomendado)', met: hasLetter },
              { label: 'Um número (recomendado)', met: hasNumber },
            ].map(({ label, met }) => (
              <li key={label} data-met={met}>
                {met ? <Check size={13} aria-hidden="true" /> : <span aria-hidden="true">○</span>}
                <span>{label}</span><span className="sr-only">{met ? ' atendido' : ' pendente'}</span>
              </li>
            ))}
          </ul>
          <div className="tenders-auth-strength" data-strength={strength}>
            <meter min={0} max={3} value={strength} aria-label="Força da senha" aria-valuetext={strengthLabel} />
            <span>{strengthLabel}</span>
          </div>
        </div>
      </Field>
      </>)}
      <label htmlFor={termsId} className="tenders-auth-terms"
        onMouseDown={(event) => { if (event.target !== event.currentTarget.control) event.preventDefault(); }}>
        <input id={termsId} type="checkbox" required checked={accepted}
          onChange={(event) => setAccepted(event.target.checked)} />
        <span>Li e aceito os Termos de Uso e a Política de Privacidade, incluindo o tratamento de dados conforme a LGPD.</span>
      </label>
      {globalError && <p role="alert" className="tenders-auth-error">{globalError}</p>}
      <Button type="submit" disabled={!canSubmit || submitting} className={`${submitClassName} tenders-auth-button`}>
        {submitting ? 'Criando conta...' : 'Criar conta'}
      </Button>
      <div className="tenders-auth-links">
        <button type="button" onClick={() => onTerms('termos')} className="tenders-auth-link">Termos de Uso</button>
        <button type="button" onClick={() => onTerms('privacidade')} className="tenders-auth-link">Política de Privacidade</button>
        <button type="button" onClick={() => onLogin()} className="tenders-auth-link">
          <ArrowLeft size={14} aria-hidden="true" /> Voltar para o login
        </button>
      </div>
    </form>
  );
}
