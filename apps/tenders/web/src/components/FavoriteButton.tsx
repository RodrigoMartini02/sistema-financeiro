import { Heart } from 'lucide-react';
import { Button } from '@ui/components/button';
import { useToggleContractFavorite } from '../hooks/useContractFavorite';
import { useToggleFavorite } from '../hooks/useNoticeFavorite';
import type { ContractListItem, NoticeListItem } from '../types';

// Coração de favorito (card, tabela e detalhe), da pessoa logada, para edital
// e para contrato. Enquanto grava, o coração já mostra o estado escolhido; com
// erro, volta e a mensagem aparece.

/** Só o coração (card e tabela) ou coração com texto (detalhe). */
type FavoriteVariant = 'icon' | 'labeled';

interface FavoriteToggleProps {
  favorite: boolean;
  pending: boolean;
  errorMessage: string | null;
  onToggle: () => void;
  variant: FavoriteVariant;
}

function FavoriteToggle({ favorite, pending, errorMessage, onToggle, variant }: FavoriteToggleProps) {
  const actionLabel = favorite ? 'Remover dos favoritos' : 'Favoritar';
  const labeled = variant === 'labeled';
  return (
    <span className="inline-flex flex-col items-start gap-1">
      {/* Sem `disabled` enquanto grava, para o foco não sair do botão. */}
      <Button
        type="button"
        variant={labeled ? 'secondary' : 'ghost'}
        size={labeled ? 'sm' : 'icon'}
        aria-pressed={favorite}
        aria-label={labeled ? undefined : actionLabel}
        title={actionLabel}
        aria-busy={pending}
        onClick={() => {
          if (!pending) onToggle();
        }}
        className="tenders-favorite"
        icon={<Heart size={16} className={favorite ? 'fill-current' : undefined} aria-hidden="true" />}
      >
        {labeled && (favorite ? 'Favorito' : 'Favoritar')}
      </Button>
      {errorMessage && (
        <span role="alert" className="text-[11px] font-medium text-red-600 dark:text-red-400">
          {errorMessage}
        </span>
      )}
    </span>
  );
}

interface FavoriteButtonProps {
  notice: Pick<NoticeListItem, 'id' | 'isFavorite'>;
  variant?: FavoriteVariant;
}

export function FavoriteButton({ notice, variant = 'icon' }: FavoriteButtonProps) {
  const toggle = useToggleFavorite();
  const favorite = toggle.isPending && toggle.variables ? toggle.variables.favorite : notice.isFavorite;
  return (
    <FavoriteToggle
      favorite={favorite}
      pending={toggle.isPending}
      errorMessage={toggle.error?.message ?? null}
      onToggle={() => toggle.mutate({ noticeId: notice.id, favorite: !notice.isFavorite })}
      variant={variant}
    />
  );
}

interface ContractFavoriteButtonProps {
  contract: Pick<ContractListItem, 'pncpControlNumber' | 'isFavorite'>;
  variant?: FavoriteVariant;
}

export function ContractFavoriteButton({ contract, variant = 'icon' }: ContractFavoriteButtonProps) {
  const toggle = useToggleContractFavorite();
  const favorite = toggle.isPending && toggle.variables ? toggle.variables.favorite : contract.isFavorite;
  return (
    <FavoriteToggle
      favorite={favorite}
      pending={toggle.isPending}
      errorMessage={toggle.error?.message ?? null}
      onToggle={() => toggle.mutate({ contractKey: contract.pncpControlNumber, favorite: !contract.isFavorite })}
      variant={variant}
    />
  );
}
