import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tendersQueryKeys } from '../services/queryKeys';
import {
  confirmProfileEmail,
  fetchOwnerProfile,
  removeOwnerPhoto,
  updateOwnerProfile,
  uploadOwnerPhoto,
} from '../services/settingsService';
import { getUser } from '../services/session';
import type { TendersApiError } from '../services/tendersApiError';
import type { OwnerProfileChange, OwnerProfileUpdate } from '../types';
import { rememberLoggedUserName } from '../utils/loggedUser';

/** Perfil do usuário da sessão de Licitações. */
export function useOwnerProfile(enabled: boolean) {
  const userId = getUser()?.id;
  return useQuery<OwnerProfileChange, TendersApiError>({
    queryKey: [...tendersQueryKeys.ownerProfile, userId],
    queryFn: fetchOwnerProfile,
    enabled: enabled && userId !== undefined,
    // Os links das fotos duram pouco: o perfil é buscado de novo sempre que o modal abre.
    staleTime: 0,
  });
}

/** Edição do perfil próprio. A sessão alimenta a identidade na barra superior. */
export function useOwnerProfileMutations() {
  const queryClient = useQueryClient();
  const store = (change: OwnerProfileChange) => {
    queryClient.setQueryData([...tendersQueryKeys.ownerProfile, change.profile.userId], change);
  };
  const syncIdentity = (change: OwnerProfileChange) => {
    store(change);
    const { userId, name, lastName, email } = change.profile;
    if (getUser()?.id === userId) rememberLoggedUserName(name, lastName, email);
  };

  async function update(input: OwnerProfileUpdate): Promise<void> {
    // The profile request may contain a new password. Keep it out of the mutation cache.
    syncIdentity(await updateOwnerProfile(input));
  }

  async function confirmEmail(requestId: string, code: string): Promise<void> {
    const change = await confirmProfileEmail(requestId, code);
    syncIdentity(change);
    queryClient.setQueryData(tendersQueryKeys.profileEmail(change.profile.userId), { pending: null });
  }
  const uploadPhoto = useMutation<OwnerProfileChange, TendersApiError, string>({
    mutationFn: uploadOwnerPhoto,
    onSuccess: store,
  });
  const removePhoto = useMutation<OwnerProfileChange, TendersApiError, void>({
    mutationFn: removeOwnerPhoto,
    onSuccess: store,
  });

  return { update, confirmEmail, uploadPhoto, removePhoto };
}
