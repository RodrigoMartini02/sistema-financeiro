import { useId, useState, type FormEvent } from 'react';
import { Button } from '@ui/components/button';
import { Field, PasswordInput } from '@ui/components/form';
import { changeOwnerPassword } from '../../services/settingsService';

interface OwnerPasswordFormProps {
  onBack: () => void;
  onChanged: () => void;
}

const passwordAction = 'ui-password-action text-slate-600 dark:text-slate-300';

export function OwnerPasswordForm({ onBack, onChanged }: OwnerPasswordFormProps) {
  const id = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const fields = new FormData(event.currentTarget);
    const currentPassword = String(fields.get('currentPassword') ?? '');
    const newPassword = String(fields.get('newPassword') ?? '');
    const confirmation = String(fields.get('confirmation') ?? '');
    if (confirmation !== newPassword) {
      setError('A confirmação deve ser igual à nova senha.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await changeOwnerPassword({ currentPassword, newPassword, confirmation });
      onChanged();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível alterar a senha agora.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="grid gap-3.5" onSubmit={handleSubmit}>
      <h3 className="text-sm font-medium text-slate-900 dark:text-slate-100">Alterar senha</h3>
      <Field label="Senha atual" htmlFor={`${id}-current`} required>
        <PasswordInput id={`${id}-current`} name="currentPassword" autoComplete="current-password"
          autoFocus required disabled={saving} toggleClassName={passwordAction} />
      </Field>
      <Field label="Nova senha" htmlFor={`${id}-new`} required hint="Use pelo menos 8 caracteres.">
        <PasswordInput id={`${id}-new`} name="newPassword" autoComplete="new-password"
          minLength={8} required disabled={saving} toggleClassName={passwordAction} />
      </Field>
      <Field label="Confirmar nova senha" htmlFor={`${id}-confirmation`} required>
        <PasswordInput id={`${id}-confirmation`} name="confirmation" autoComplete="new-password"
          required disabled={saving} toggleClassName={passwordAction} />
      </Field>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onBack} disabled={saving}>Voltar</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Salvando…' : 'Salvar senha'}</Button>
      </div>
    </form>
  );
}
