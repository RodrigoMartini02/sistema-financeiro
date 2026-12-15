import { useId, useState, type FormEvent } from 'react';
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

interface OwnerProfileDialogProps {
  /** Perfil do titular; fechado: null. */
  profile: OwnerProfile | null;
  onClose: () => void;
  focusPassword?: boolean;
}

/** Edição do perfil e da senha do titular no mesmo modal. */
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
  const { update, uploadPhoto, removePhoto } = useOwnerProfileMutations();
  const passwordId = useId();
  const [values, setValues] = useState<OwnerFormValues>(() => ownerFormValuesFrom(profile));
  const [nameError, setNameError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<Error | null>(null);

  const photoBusy = uploadPhoto.isPending || removePhoto.isPending;
  const photoError = (uploadPhoto.error ?? removePhoto.error)?.message ?? null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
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
    <form className="grid gap-3.5" onSubmit={handleSubmit} noValidate>
      <PhotoControl
        name={fullName(profile)}
        photoUrl={profile.photoUrl}
        onUpload={(image) => uploadPhoto.mutate(image)}
        onRemove={() => removePhoto.mutate()}
        busy={photoBusy}
        error={photoError}
      />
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
      {profile.inlinePasswordChangeAvailable && (
        <Field label="Nova senha" htmlFor={passwordId}>
          <PasswordInput id={passwordId} name="newPassword" autoComplete="new-password"
            disabled={saving}
            data-dialog-autofocus={focusPassword ? true : undefined}
            toggleClassName="absolute right-1 top-1/2 grid h-6 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-600" />
        </Field>
      )}
      <p className="break-all text-[11.5px] text-slate-500 dark:text-slate-400">{profile.email}</p>
      {saveError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">{saveError.message}</p>
      )}
      {saveError instanceof TendersApiError && saveError.code === 'PASSWORD_REAUTH_REQUIRED' && (
        <Button type="button" variant="secondary" onClick={() => logout()}>Entrar novamente</Button>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar'}</Button>
      </div>
    </form>
  );
}
