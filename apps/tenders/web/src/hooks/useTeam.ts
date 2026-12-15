import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { tendersQueryKeys } from '../services/queryKeys';
import { fetchTeam, removeTeamUserPhoto, uploadTeamUserPhoto } from '../services/settingsService';
import type { TendersApiError } from '../services/tendersApiError';
import type { TeamMember, TeamMemberChange } from '../types';

/** Colaboradores da conta (só o titular), com os dados de trabalho e o link da foto. */
export function useTeam() {
  return useQuery<TeamMember[], TendersApiError>({
    queryKey: tendersQueryKeys.team,
    queryFn: fetchTeam,
    // Os links das fotos duram pouco: a lista é buscada de novo sempre que o modal abre.
    staleTime: 0,
  });
}

export function useTeamMemberPhoto() {
  const queryClient = useQueryClient();
  return useMutation<TeamMemberChange, TendersApiError, { userId: number; image: string | null }>({
    mutationFn: ({ userId, image }) => image === null ? removeTeamUserPhoto(userId) : uploadTeamUserPhoto(userId, image),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: tendersQueryKeys.team }),
  });
}
