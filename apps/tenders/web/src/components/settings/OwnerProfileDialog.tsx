import { lazy, Suspense, useId, useState, type FormEvent } from 'react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, PasswordInput } from '@ui/components/form';
import { formatPhone } from '@ui/utils/brazilDocuments';
import { useOwnerProfileMutations } from '../../hooks/useOwnerProfile';
import { logout } from '../../services/session';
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

const ProfileEmailControl = lazy(() => import('./ProfileEmailControl').then(({ ProfileEmailControl }) => ({ default: ProfileEmailControl })));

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
  const formId = useId();
  const passwordId = useId();
  const [values, setValues] = useState<OwnerFormValues>(() => ownerFormValuesFrom(profile));
  const [nameError, setNameError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [saveError, setSaveError] = useState<Error | null>(null);

  const photoBusy = uploadPhoto.isPending || removePhoto.isPending;
  const photoError = (uploadPhoto.error ?? removePhoto.error)?.message ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || emailBusy) return;
    const found = validateOwnerForm(values);
    setNameError(found.name);
    if (found.name) {
      return;
    }
    const newPassword = new FormData(event.currentTarget).get('newPassword');
    const changes = buildOwnerProfileUpdate(values);
    if (typeof newPassword === 'string' && newPassword.length > 0) {
      changes.newPassword = newPassword;
    }
    setSaveError(null);
    setSaving(true);
    try {
      await update(changes);
      onClose();
    } catch (error) {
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
        busy={photoBusy || saving || emailBusy}
        error={photoError}
      />
      <form id={formId} className="grid gap-3" onSubmit={handleSubmit} noValidate>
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
      </form>
      <fieldset className="grid gap-3 rounded-lg border border-slate-200 px-3 pb-3 pt-2 dark:border-slate-600">
        <legend className="px-1 text-sm font-medium">Acesso</legend>
        <Suspense fallback={<p role="status" className="text-xs text-slate-500">Carregando dados de acesso…</p>}>
          <ProfileEmailControl userId={profile.userId} email={profile.email} disabled={saving || photoBusy}
            onBusyChange={setEmailBusy} confirm={confirmEmail} />
        </Suspense>
        {profile.inlinePasswordChangeAvailable && (
          <Field label="Nova senha" htmlFor={passwordId}>
            <PasswordInput id={passwordId} name="newPassword" form={formId} autoComplete="new-password"
              disabled={saving || emailBusy}
              data-dialog-autofocus={focusPassword ? true : undefined}
              toggleClassName="absolute right-1 top-1/2 grid h-6 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-600" />
          </Field>
        )}
      </fieldset>
      {saveError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">{saveError.message}</p>
      )}
      {saveError instanceof TendersApiError && saveError.code === 'PASSWORD_REAUTH_REQUIRED' && (
        <Button type="button" variant="secondary" onClick={() => logout()}>Entrar novamente</Button>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" form={formId} disabled={saving || emailBusy || photoBusy}>{saving ? 'Salvando…' : 'Salvar'}</Button>
      </div>
    </div>
  );
}
