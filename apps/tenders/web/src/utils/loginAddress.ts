// Parâmetro que o site entende para abrir o login de uma solução (`?entrar=1`).
// Finanças tem a mesma constante: o valor é um contrato entre o site e os produtos.
const LOGIN_REQUEST_PARAM = 'entrar';

export const TENDERS_PUBLIC_ADDRESS = '/licitacoes/';

/** Entrada de Licitações sem sessão ou com a sessão vencida. */
export const TENDERS_LOGIN_ADDRESS = `${TENDERS_PUBLIC_ADDRESS}?${LOGIN_REQUEST_PARAM}=1`;
