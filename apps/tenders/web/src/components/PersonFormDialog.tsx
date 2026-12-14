import { useState, type FormEvent } from 'react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input } from '@ui/components/form';
import { formatCpf, formatPhone } from '@ui/utils/brazilDocuments';
import { isCompanyPartnerRole } from '../../../api/src/domains';
import { useCreateVaultPerson, useUpdateVaultPerson } from '../hooks/useVault';
import type { VaultPerson } from '../types';
import {
  EMPTY_PERSON_FORM,
  MAX_PERSON_EMAIL_LENGTH,
  MAX_PERSON_JOB_TITLE_LENGTH,
  MAX_PERSON_NAME_LENGTH,
  MAX_PERSON_PHONE_LENGTH,
  buildNewPerson,
  buildPersonChanges,
  personFormFrom,
  validatePersonForm,
  type PersonFormErrors,
  type PersonFormValues,
} from '../utils/vault';

// Cadastrar ou editar uma pessoa ligada à empresa (sócio, representante legal, procurador, responsável técnico). Só o titular
// a vê. O CPF é único na conta; a API confere de novo tudo o que aqui se confere e responde "já existe" se o CPF repetir.

export type PersonFormTarget =
  | { mode: 'create'; user?: { id: number; name: string; cpf: string; email: string; phone: string } }
  | { mode: 'edit'; person: VaultPerson };

interface PersonFormDialogProps {
  target: PersonFormTarget | null;
  /** Os papéis da lista padrão (`GET /domains`). */
  roles: ReadonlyArray<{ id: string; name: string }>;
  onClose: () => void;
}

export function PersonFormDialog({ target, roles, onClose }: PersonFormDialogProps) {
  const editing = target?.mode === 'edit';
  return (
    <Dialog
      portal open={target !== null}
      title={editing ? `Editar ficha de ${target.person.name}` : target?.user ? 'Cadastrar ficha pessoal' : 'Cadastrar dependente'}
      onClose={onClose}
      size="card"
    >
      {target && <PersonForm key={target.mode === 'edit' ? target.person.id : target.user?.id ?? 'new'} target={target} roles={roles} onClose={onClose} />}
    </Dialog>
  );
}

function PersonForm({ target, roles, onClose }: { target: PersonFormTarget; roles: PersonFormDialogProps['roles']; onClose: () => void }) {
  const create = useCreateVaultPerson();
  const update = useUpdateVaultPerson();
  const [values, setValues] = useState<PersonFormValues>(() => {
    if (target.mode === 'edit') return personFormFrom(target.person, formatCpf);
    const defaults = { ...EMPTY_PERSON_FORM, roles: ['EQUIPE'] };
    if (!target.user) return defaults;
    return { ...defaults, name: target.user.name, cpf: formatCpf(target.user.cpf),
      email: target.user.email, phone: target.user.phone };
  });
  const [errors, setErrors] = useState<PersonFormErrors>({});
  const saving = create.isPending || update.isPending;
  const submitError = (create.error ?? update.error)?.message ?? null;

  const setField = <K extends keyof PersonFormValues>(field: K, value: PersonFormValues[K]) => {
    setValues((current) => ({ ...current, [field]: value }));
  };

  const toggleRole = (roleId: string, checked: boolean) => {
    setValues((current) => ({
      ...current,
      roles: checked ? [...current.roles, roleId] : current.roles.filter((role) => role !== roleId),
    }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = validatePersonForm(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (target.mode === 'edit') {
      update.mutate({ id: target.person.id, changes: buildPersonChanges(values) }, { onSuccess: onClose });
      return;
    }
    const input = buildNewPerson(values);
    create.mutate(target.user ? { ...input, userId: target.user.id } : input, { onSuccess: onClose });
  };

  return (
    <form className="grid gap-3.5" onSubmit={handleSubmit} noValidate>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Nome" required error={errors.name}>
          <Input aria-label="Nome" value={values.name} onChange={(event) => setField('name', event.target.value)} maxLength={MAX_PERSON_NAME_LENGTH} data-dialog-autofocus />
        </Field>
        <Field label="CPF" required error={errors.cpf}>
          <Input
            aria-label="CPF"
            inputMode="numeric"
            placeholder="000.000.000-00"
            value={values.cpf}
            onChange={(event) => setField('cpf', formatCpf(event.target.value))}
            maxLength={14}
            autoComplete="off"
          />
        </Field>
        <Field label="Cargo" hint="Opcional.">
          <Input
            aria-label="Cargo"
            value={values.jobTitle}
            onChange={(event) => setField('jobTitle', event.target.value)}
            maxLength={MAX_PERSON_JOB_TITLE_LENGTH}
            placeholder="Ex.: Diretora comercial"
          />
        </Field>
        <Field label="Telefone" hint="Opcional.">
          <Input
            aria-label="Telefone"
            inputMode="tel"
            placeholder="(00) 00000-0000"
            value={values.phone}
            onChange={(event) => setField('phone', formatPhone(event.target.value))}
            maxLength={MAX_PERSON_PHONE_LENGTH}
          />
        </Field>
      </div>
      <Field label="E-mail" error={errors.email} hint="Opcional.">
        <Input
          aria-label="E-mail"
          type="email"
          value={values.email}
          onChange={(event) => setField('email', event.target.value)}
          maxLength={MAX_PERSON_EMAIL_LENGTH}
          autoComplete="off"
        />
      </Field>

      <Field label="Papéis na empresa" required error={errors.roles}>
        <div role="group" aria-label="Papéis na empresa" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {roles.filter(({ id }) => !isCompanyPartnerRole(id)).map((role) => (
            <label key={role.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-sm dark:border-slate-600">
              <input type="checkbox" className="size-4 shrink-0 accent-brand-600" checked={values.roles.includes(role.id)}
                onChange={(event) => toggleRole(role.id, event.target.checked)} />
              {role.name}
            </label>
          ))}
        </div>
        {roles.some(({ id }) => isCompanyPartnerRole(id) && values.roles.includes(id)) && (
          <p className="text-xs text-slate-500 dark:text-slate-400">A qualificação de sócio é editada no quadro societário.</p>
        )}
      </Field>

      {submitError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {submitError}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? 'Salvando…' : target.mode === 'create' ? 'Cadastrar' : 'Salvar'}
        </Button>
      </div>
    </form>
  );
}
