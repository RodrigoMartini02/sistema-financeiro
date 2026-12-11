import { useEffect, useReducer } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Conta } from '../types/config';
import { fetchContas } from '../services/configService';
import { queryKeys } from '../services/queryKeys';
import { usePlanFeatures } from './usePlanFeatures';
import { getActiveAccountId, getActiveAccountType, setActiveAccount } from '../services/session';

interface UseActiveAccountOptions {
  enabled?: boolean;
  initializeWithoutReload?: boolean;
}

/**
 * No Starter só a Conta Padrão é usada (a API recusa as outras): as demais
 * nem entram no seletor. Sem Conta Padrão na lista, segue a lista inteira.
 */
export function accountsAllowedByPlan(contas: Conta[], premium: boolean): Conta[] {
  if (premium) {
    return contas;
  }

  const defaultAccounts = contas.filter((c) => c.eh_padrao);
  return defaultAccounts.length > 0 ? defaultAccounts : contas;
}

export function useActiveAccount({ enabled = true, initializeWithoutReload = false }: UseActiveAccountOptions = {}) {
  const { premium, planReady } = usePlanFeatures({ enabled });
  const [, refreshAccount] = useReducer((revision: number) => revision + 1, 0);
  const contas = useQuery({
    queryKey: queryKeys.contas,
    queryFn: () => fetchContas(),
    enabled,
  });
  const data = planReady ? accountsAllowedByPlan(contas.data ?? [], premium) : [];
  const storedId = getActiveAccountId();
  const activeId = storedId === null ? null : String(storedId);
  const activeAccount = data.find((c) => String(c.id) === activeId) ?? data[0];

  useEffect(() => {
    if (!enabled) return;
    if (!activeAccount) return;

    if (String(activeAccount.id) !== activeId) {
      setActiveAccount({ id: activeAccount.id, name: activeAccount.nome, type: activeAccount.tipo });
      if (activeId === null && initializeWithoutReload) refreshAccount();
      else window.location.reload();
      return;
    }

    if (getActiveAccountType() !== activeAccount.tipo) {
      setActiveAccount({ id: activeAccount.id, name: activeAccount.nome, type: activeAccount.tipo });
    }
  }, [enabled, activeId, activeAccount, initializeWithoutReload]);

  const select = (c: Conta) => {
    if (String(c.id) === activeId) return;
    setActiveAccount({ id: c.id, name: c.nome, type: c.tipo });
    window.location.reload();
  };

  // true no ciclo de render em que o efeito acima ainda vai gravar
  // contaAtivaId e recarregar a página — quem consome este hook para decidir
  // "a conta ativa já está estável" deve tratar isso como não resolvido
  // ainda, senão dispara buscas com o localStorage prestes a mudar.
  const willReloadForAccountSwitch = !!activeAccount && String(activeAccount.id) !== activeId;

  return { contas: data, activeId, activeAccount, select, isLoading: contas.isLoading,
    isError: contas.isError, refetch: contas.refetch, willReloadForAccountSwitch };
}
