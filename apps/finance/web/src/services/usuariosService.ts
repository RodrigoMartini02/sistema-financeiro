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

export interface UsuarioListItem {
  id: number; nome: string; sobrenome?: string | null; email: string;
  documento?: string; tipo: string; status: string;
  pais?: string | null; estado?: string | null; cidade?: string | null;
  data_cadastro?: string; data_atualizacao?: string;
}

export interface UsuarioListResponse {
  data: UsuarioListItem[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface UsuarioCreateBody {
  nome: string; sobrenome?: string; email: string; documento: string;
  senha: string; tipo?: string; status?: string;
  pais?: string; estado?: string; cidade?: string;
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

export async function fetchUsuarios(params: {
  page?: number; limit?: number; search?: string; tipo?: string; status?: string;
}): Promise<UsuarioListResponse> {
  const q = new URLSearchParams();
  if (params.page) q.set('page', String(params.page));
  if (params.limit) q.set('limit', String(params.limit));
  if (params.search) q.set('search', params.search);
  if (params.tipo && params.tipo !== 'todos') q.set('tipo', params.tipo);
  if (params.status && params.status !== 'todos') q.set('status', params.status);
  return apiRequest<UsuarioListResponse>(`/usuarios?${q}`);
}

export async function createUsuario(body: UsuarioCreateBody): Promise<UsuarioListItem> {
  const r = await apiRequest<{ success: boolean; data: UsuarioListItem }>('/usuarios', {
    method: 'POST', body: JSON.stringify(body),
  });
  return r.data;
}

export async function updateUsuarioStatus(id: number, status: string): Promise<void> {
  await apiRequest<{ success: boolean }>(`/usuarios/${id}/status`, {
    method: 'PUT', body: JSON.stringify({ status }),
  });
}

export async function deleteUsuario(id: number): Promise<void> {
  await apiRequest<{ success: boolean }>(`/usuarios/${id}`, { method: 'DELETE' });
}
