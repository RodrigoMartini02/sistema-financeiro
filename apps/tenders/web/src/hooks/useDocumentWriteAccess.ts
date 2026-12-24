import { getUser } from '../services/session';
import { useTenderAccess } from './useTenderAccess';
import { useVaultPeople } from './useVault';

export interface DocumentWriteAccess {
  /** Pode criar, trocar, assinar e apagar o documento desta pessoa (`null`: da empresa). */
  canWrite: (personId: number | null | undefined) => boolean;
  /** As fichas do próprio dependente (vazio para o titular, que altera todas). */
  ownPersonIds: ReadonlySet<number>;
}

/**
 * Quem altera cada documento do acervo (task F): o titular altera tudo; o dependente vê todos, mas só cria, troca e
 * apaga os da própria ficha (a pessoa ligada ao usuário dele). A API confere de novo.
 */
export function useDocumentWriteAccess(): DocumentWriteAccess {
  const dependent = useTenderAccess(true).data?.role === 'DEPENDENTE';
  const people = useVaultPeople(dependent);
  const userId = getUser()?.id;
  const ownPersonIds = new Set(dependent ? people.data?.items
    .filter((person) => userId !== undefined && person.userId === userId).map(({ id }) => id) : []);
  return { canWrite: (personId) => !dependent || (personId != null && ownPersonIds.has(personId)), ownPersonIds };
}
