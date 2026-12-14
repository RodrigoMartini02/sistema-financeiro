import { apiRequest } from './apiClient';

export interface UsuarioMe {
  id: number; nome: string; sobrenome?: string | null; email: string;
  documento?: string; tipo: string; status: string;
  pais?: string | null; estado?: string | null; cidade?: string | null;
  telefone?: string | null; data_nascimento?: string | null;
  foto?: string | null; data_cadastro?: string;
  plano_status?: string; plano_tipo?: string;
  canViewAnalytics?: boolean;
  // Nome da conta pessoal quando cadastrado, senao o nome de login (`nome`)
  // — a mesma fonte que autorNome de despesas/receitas ja usa. Usar aqui
  // para comparar contra autorNome; nunca reenviar em PUT /users/me.
  nomeExibicao?: string;
}

export interface UsuarioMePutBody {
  nome: string; sobrenome?: string; email?: string; documento?: string;
  pais?: string; estado?: string; cidade?: string;
  telefone?: string; data_nascimento?: string;
  nova_senha?: string;
}

export async function fetchMe(): Promise<UsuarioMe> {
  return apiRequest<UsuarioMe>('/usuarios/me');
}

export async function updateMe(body: UsuarioMePutBody): Promise<UsuarioMe> {
  return apiRequest<UsuarioMe>('/usuarios/me', {
    method: 'PUT', body: JSON.stringify(body),
  });
}

/** Troca só a senha do usuário logado; o perfil não é reenviado. */
export async function updatePassword(novaSenha: string): Promise<void> {
  await apiRequest<{ success: boolean; message: string }>('/users/me/password', {
    method: 'PUT', body: JSON.stringify({ nova_senha: novaSenha }),
  });
}

export async function updateFoto(foto: string | null): Promise<void> {
  await apiRequest<{ success: boolean; message: string }>('/usuarios/current/photo', {
    method: 'PUT', body: JSON.stringify({ foto }),
  });
}
