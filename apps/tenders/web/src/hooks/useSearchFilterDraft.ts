import { useState } from 'react';

/** O endereço representa a consulta aplicada. Editar a lateral só atualiza o rascunho da tela. */
export function useSearchFilterDraft<State>(applied: State) {
  const [draft, setDraft] = useState<{ base: State; value: State }>();
  return {
    filters: draft?.base === applied ? draft.value : applied,
    editFilters: (value: State) => setDraft({ base: applied, value }),
    resetFilters: () => setDraft(undefined),
  };
}
