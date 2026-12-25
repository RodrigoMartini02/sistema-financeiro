import { useEffect, useRef, useState } from 'react';
import { PostalCodeNotFound, findPostalAddress, type PostalAddress } from '../utils/postalAddress';

export type PostalLookupStatus = 'idle' | 'loading' | 'not_found' | 'error';

const MESSAGES: Record<Exclude<PostalLookupStatus, 'idle'>, string> = {
  loading: 'Consultando CEP…',
  not_found: 'CEP não encontrado. Preencha o endereço manualmente.',
  error: 'Não foi possível consultar o CEP. Preencha o endereço manualmente.',
};

/**
 * Busca o endereço quando o CEP digitado chega a 8 dígitos e entrega o resultado a `apply`. Resposta de um CEP que já
 * mudou é descartada, e `apply` é sempre a do último render, para não apagar o que a pessoa digitou durante a busca.
 */
export function usePostalAutofill(apply: (found: PostalAddress) => void) {
  const [status, setStatus] = useState<PostalLookupStatus>('idle');
  const requested = useRef('');
  const latestApply = useRef(apply);
  useEffect(() => {
    latestApply.current = apply;
  });

  function lookup(cep: string) {
    const digits = cep.replace(/\D/g, '');
    requested.current = digits;
    if (digits.length !== 8) {
      setStatus('idle');
      return;
    }
    setStatus('loading');
    findPostalAddress(digits).then((found) => {
      if (requested.current !== digits) return;
      setStatus('idle');
      latestApply.current(found);
    }, (error: unknown) => {
      if (requested.current !== digits) return;
      setStatus(error instanceof PostalCodeNotFound ? 'not_found' : 'error');
    });
  }

  return { lookup, status, message: status === 'idle' ? null : MESSAGES[status] };
}
