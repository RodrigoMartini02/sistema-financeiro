import { useId, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, PasswordInput } from '@ui/components/form';
import { formatPhone } from '@ui/utils/brazilDocuments';
import { useOwnerProfileMutations } from '../../hooks/useOwnerProfile';
import { tendersQueryKeys } from '../../services/queryKeys';
import { logout } from '../../services/session';
import { fetchPendingProfileEmail, requestProfileEmail } from '../../services/settingsService';
import { TendersApiError } from '../../services/tendersApiError';
import type { OwnerProfile } from '../../types';
import {
  buildOwnerProfileUpdate,
  fullName,
  ownerFormValuesFrom,
  validateOwnerForm,
  type OwnerFormValues,
} from '../../utils/teamMembers';
import { PhotoControl } from './PhotoControl';

interface OwnerProfileDialogProps {
  /** Perfil da sessão; fechado: null. */
  profile: OwnerProfile | null;
  onClose: () => void;
  focusPassword?: boolean;
}

/** Edição do perfil e do acesso no mesmo modal. */
export function OwnerProfileDialog({ profile, onClose, focusPassword = false }: OwnerProfileDialogProps) {
  return (
    <Dialog portal open={profile !== null} title="Meus dados" onClose={onClose} size="sm">
      {profile && <OwnerProfileForm key={profile.userId} profile={profile} onClose={onClose}
        focusPassword={focusPassword && profile.inlinePasswordChangeAvailable === true} />}
    </Dialog>
  );
}

function OwnerProfileForm({ profile, onClose, focusPassword }: {
  profile: OwnerProfile;
  onClose: () => void;
  focusPassword: boolean;
}) {
  const { update, confirmEmail, uploadPhoto, removePhoto } = useOwnerProfileMutations();
  const client = useQueryClient();
  const emailId = useId();
  const passwordId = useId();
  const confirmationId = useId();
  const [values, setValues] = useState<OwnerFormValues>(() => ownerFormValuesFrom(profile));
  const [emailDraft, setEmailDraft] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<Error | null>(null);
  const [emailSaved, setEmailSaved] = useState(false);

  const emailQueryKey = tendersQueryKeys.profileEmail(profile.userId);
  const emailQuery = useQuery({ queryKey: emailQueryKey, queryFn: fetchPendingProfileEmail, retry: false });
  const pendingEmail = emailQuery.data?.pending;
  const email = emailDraft ?? pendingEmail?.email ?? profile.email;
  const newEmail = email.trim().toLowerCase();
  const emailChanged = newEmail !== profile.email.toLowerCase();
  const confirmation = emailChanged && pendingEmail?.email === newEmail ? pendingEmail : null;

  const withoutPassword = profile.hasPassword === false;
  const photoBusy = uploadPhoto.isPending || removePhoto.isPending;
  const photoError = (uploadPhoto.error ?? removePhoto.error)?.message ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || photoBusy || (emailChanged && emailQuery.isFetching)) return;
    const found = validateOwnerForm(values);
    setNameError(found.name);
    if (found.name) {
      return;
    }
    const form = event.currentTarget;
    const emailInput = form.elements.namedItem('email');
    if (emailChanged && emailInput instanceof HTMLInputElement && !emailInput.validity.valid) {
      setSaveError(new Error('Informe um e-mail válido.'));
      return;
    }
    const fields = new FormData(form);
    const newPassword = fields.get('newPassword');
    const changes = buildOwnerProfileUpdate(values);
    if (typeof newPassword === 'string' && newPassword.length > 0) {
      changes.newPassword = newPassword;
    }
    setSaveError(null);
    setSaving(true);
    try {
      if (emailChanged && !confirmation) {
        const result = await requestProfileEmail(newEmail, String(fields.get('currentPassword') ?? ''));
        await client.cancelQueries({ queryKey: emailQueryKey });
        client.setQueryData(emailQueryKey, result);
        return;
      }
      if (confirmation) {
        await confirmEmail(confirmation.requestId, String(fields.get('emailCode') ?? ''));
        setEmailDraft(null);
        setEmailSaved(true);
      }
      const savedProfile = buildOwnerProfileUpdate(ownerFormValuesFrom(profile));
      if (changes.newPassword || changes.name !== savedProfile.name || changes.lastName !== savedProfile.lastName || changes.phone !== savedProfile.phone) {
        await update(changes);
      }
      onClose();
    } catch (error) {
      if (confirmation && error instanceof TendersApiError && [410, 429].includes(error.status)) {
        client.setQueryData(emailQueryKey, { pending: null });
      }
      setSaveError(error instanceof Error ? error : new Error('Não foi possível salvar o perfil agora.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-3.5">
      <PhotoControl
        name={fullName(profile)}
        photoUrl={profile.photoUrl}
        onUpload={(image) => uploadPhoto.mutate(image)}
        onRemove={() => removePhoto.mutate()}
        busy={photoBusy || saving}
        error={photoError}
      />
      <form className="grid gap-3" onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nome" required error={nameError}>
            <Input
              aria-label="Nome"
              value={values.name}
              onChange={(event) => setValues((current) => ({ ...current, name: event.target.value }))}
              maxLength={255}
              data-dialog-autofocus={focusPassword ? undefined : true}
            />
          </Field>
          <Field label="Sobrenome">
            <Input
              aria-label="Sobrenome"
              value={values.lastName}
              onChange={(event) => setValues((current) => ({ ...current, lastName: event.target.value }))}
              maxLength={255}
            />
          </Field>
        </div>
        <Field label="Telefone">
          <Input
            aria-label="Telefone"
            inputMode="tel"
            placeholder="(00) 00000-0000"
            value={values.phone}
            onChange={(event) => setValues((current) => ({ ...current, phone: formatPhone(event.target.value) }))}
            maxLength={20}
          />
        </Field>
        <fieldset disabled={saving} className="grid gap-3 rounded-lg border border-slate-200 px-3 pb-3 pt-2 dark:border-slate-600">
          <legend className="px-1 text-sm font-medium">Acesso</legend>
          <Field label="E-mail de login" htmlFor={emailId}>
            <Input id={emailId} name="email" type="email" autoComplete="email" maxLength={255} required
              value={email} onChange={(event) => { setEmailDraft(event.target.value); setSaveError(null); setEmailSaved(false); }} />
          </Field>
          {profile.inlinePasswordChangeAvailable && (
            <Field label={withoutPassword ? 'Criar senha' : 'Nova senha'} htmlFor={passwordId}
              hint={withoutPassword ? 'Sua conta entra pelo Google. Com uma senha, você também entra com o e-mail.' : undefined}>
              <PasswordInput id={passwordId} name="newPassword" autoComplete="new-password"
                data-dialog-autofocus={focusPassword ? true : undefined}
                toggleClassName="absolute right-1 top-1/2 grid h-6 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-600" />
            </Field>
          )}
          {confirmation ? (
            <Field label="Código de confirmação" htmlFor={confirmationId} hint={'Código enviado para ' + confirmation.email + '.'}>
              <Input id={confirmationId} name="emailCode" inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
            </Field>
          ) : emailChanged && withoutPassword ? (
            <p className="text-xs text-slate-600 dark:text-slate-300">Crie uma senha antes de trocar o e-mail: a troca desliga a entrada pelo Google.</p>
          ) : emailChanged && (
            <Field label="Senha atual" htmlFor={confirmationId} hint="Para confirmar a troca de e-mail.">
              <PasswordInput id={confirmationId} name="currentPassword" autoComplete="current-password"
                toggleClassName="absolute right-1 top-1/2 grid h-6 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-600 dark:text-slate-300" />
            </Field>
          )}
        </fieldset>
        {emailSaved && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">E-mail de login atualizado.</p>}
        {saveError && (
          <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">{saveError.message}</p>
        )}
        {saveError instanceof TendersApiError && saveError.code === 'PASSWORD_REAUTH_REQUIRED' && (
          <Button type="button" variant="secondary" onClick={() => logout()}>Entrar novamente</Button>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" disabled={saving || photoBusy || (emailChanged && emailQuery.isFetching)}>{saving ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </form>
    </div>
  );
}
