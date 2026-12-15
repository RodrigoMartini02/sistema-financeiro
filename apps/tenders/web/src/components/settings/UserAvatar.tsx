import { useEffect, useState } from 'react';
import { initials } from '../../utils/teamMembers';

interface UserAvatarProps {
  name: string;
  /** Link assinado da foto; nulo sem foto. */
  photoUrl: string | null;
  /** Lado do círculo, em px. */
  size?: number;
  variant?: 'person' | 'company';
}

/** Foto do usuário, ou as iniciais quando não há foto ou o link não abriu (o link assinado dura pouco). */
export function UserAvatar({ name, photoUrl, size = 36, variant = 'person' }: UserAvatarProps) {
  const [failed, setFailed] = useState(false);
  const [logoLoaded, setLogoLoaded] = useState(false);

  // Foto trocada (link novo): tenta de novo.
  useEffect(() => {
    setFailed(false);
    setLogoLoaded(false);
  }, [photoUrl]);

  const showPhoto = photoUrl !== null && !failed;
  const showInitials = !showPhoto || (variant === 'company' && !logoLoaded);
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden bg-brand-100 text-[12px] font-medium text-brand-700 dark:bg-brand-500/20 dark:text-brand-200 ${variant === 'company' ? 'rounded-xl' : 'rounded-full'}`}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.36)) }}
    >
      {showInitials && <span aria-hidden="true">{initials(name)}</span>}
      {showPhoto && (
        <img
          src={photoUrl}
          alt=""
          className={`h-full w-full ${variant === 'company' ? 'absolute inset-0 bg-white object-contain' : 'object-cover'}`}
          style={variant === 'company' && !logoLoaded ? { opacity: 0 } : undefined}
          onLoad={variant === 'company' ? () => setLogoLoaded(true) : undefined}
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
