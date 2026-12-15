import { useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { Field, Input, PasswordInput } from '@ui/components/form';
import { tendersQueryKeys } from '../../services/queryKeys';
import { fetchPendingProfileEmail, requestProfileEmail } from '../../services/settingsService';
import { TendersApiError } from '../../services/tendersApiError';

export function ProfileEmailControl({ userId, email, disabled, onBusyChange, confirm }: {
  userId: number;
  email: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  confirm: (requestId: string, code: string) => Promise<void>;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const queryKey = tendersQueryKeys.profileEmail(userId);
  const [open, setOpen] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const pendingQuery = useQuery({ queryKey, queryFn: fetchPendingProfileEmail, enabled: open, retry: false });
  const pending = replacing ? null : pendingQuery.data?.pending;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || disabled) return;
    const values = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    onBusyChange(true);
    try {
      if (pending) {
        await confirm(pending.requestId, String(values.get('code') ?? ''));
        setOpen(false);
        setConfirmed(true);
      } else {
        const result = await requestProfileEmail(String(values.get('email') ?? ''), String(values.get('currentPassword') ?? ''));
        await queryClient.cancelQueries({ queryKey });
        queryClient.setQueryData(queryKey, result);
        setReplacing(false);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível alterar o e-mail agora.');
      if (pending && failure instanceof TendersApiError && [410, 429].includes(failure.status)) {
        setReplacing(true);
      }
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  return <div className="grid gap-2">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <p className="text-[11.5px] text-slate-500 dark:text-slate-400">E-mail de login</p>
        <p className="break-all text-sm">{email}</p>
      </div>
      {!open && <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => {
        setConfirmed(false);
        setReplacing(false);
        setError('');
        setOpen(true);
      }}>Alterar e-mail</Button>}
    </div>
    {confirmed && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">E-mail de login atualizado.</p>}
    {open && (pendingQuery.isPending && !replacing ? <p role="status" className="text-xs">Consultando confirmação…</p> : (
      <form className="grid gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-600"
        key={pending?.requestId ?? 'request'} onSubmit={submit}>
        {pending ? <>
          <p className="break-all text-xs text-slate-600 dark:text-slate-300">Código enviado para {pending.email}.</p>
          <Field label="Código de confirmação" htmlFor={`${id}-code`}>
            <Input id={`${id}-code`} name="code" inputMode="numeric" autoComplete="one-time-code"
              pattern="[0-9]{6}" maxLength={6} required disabled={busy || disabled} />
          </Field>
        </> : <>
          <Field label="Novo e-mail" htmlFor={`${id}-email`}>
            <Input id={`${id}-email`} name="email" type="email" autoComplete="email" maxLength={255} required disabled={busy || disabled} />
          </Field>
          <Field label="Senha atual" htmlFor={`${id}-current-password`}>
            <PasswordInput id={`${id}-current-password`} name="currentPassword" autoComplete="current-password" required disabled={busy || disabled}
              toggleClassName="absolute right-1 top-1/2 grid h-6 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-600 dark:text-slate-300" />
          </Field>
        </>}
        {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={busy || disabled} onClick={() => { setError(''); setOpen(false); }}>Voltar</Button>
          {pending && <Button type="button" size="sm" variant="secondary" disabled={busy || disabled} onClick={() => { setError(''); setReplacing(true); }}>Pedir novo código</Button>}
          <Button type="submit" size="sm" disabled={busy || disabled}>{busy ? 'Aguarde…' : pending ? 'Confirmar e-mail' : 'Enviar código'}</Button>
        </div>
      </form>
    ))}
  </div>;
}
