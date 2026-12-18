import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// URL do backend. Defina EXPO_PUBLIC_API_URL no .env da raiz do app.
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';
const TOKEN_KEY = 'token_pesquisadora';
const ADMIN_KEY = 'admin_pesquisadora';

/* ---------- Token da pesquisadora ---------- */

export async function salvarToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    sessionStorage.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function lerToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return sessionStorage.getItem(TOKEN_KEY);
  }
  return SecureStore.getItemAsync(TOKEN_KEY);
}

export async function removerToken(): Promise<void> {
  if (Platform.OS === 'web') {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ADMIN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await SecureStore.deleteItemAsync(ADMIN_KEY);
}

async function salvarAdmin(admin: boolean): Promise<void> {
  const valor = admin ? 'true' : 'false';

  if (Platform.OS === 'web') {
    sessionStorage.setItem(ADMIN_KEY, valor);
    return;
  }
  await SecureStore.setItemAsync(ADMIN_KEY, valor);
}

export async function lerAdmin(): Promise<boolean> {
  const valor = Platform.OS === 'web' ? sessionStorage.getItem(ADMIN_KEY) : await SecureStore.getItemAsync(ADMIN_KEY);
  return valor === 'true';
}

/* ---------- Requisição base ---------- */

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let res: Response;

  try {
    res = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    });
  } catch {
    throw new Error('Não foi possível conectar ao servidor.');
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const temToken = Boolean (
      (options.headers as Record<string, string> | undefined)?.Authorization
    );

    if (res.status === 401 && temToken) {
      await removerToken();
      throw new Error('Sessão expirada por questão de segurança. Entre novamente.');
    }

    throw new Error(
      (data as { erro?: string }).erro ?? `Erro inesperado (código ${res.status}). Tente novamente.`
    );
  }

  return data as T;
}

/* ---------- Pesquisadoras ---------- */

export async function loginPesquisadora(email: string, senha: string): Promise<void> {
  const { token, admin } = await request<{ token: string; admin: boolean }>('/pesquisadoras/login', {
    method: 'POST',
    body: JSON.stringify({ email, senha }),
  });

  await salvarToken(token);
  await salvarAdmin(Boolean(admin));
}

export async function cadastrarPesquisadora(
  email: string,
  senha: string,
): Promise<void> {
  await request<{ id: number; email: string }>('/pesquisadoras/cadastro', {
    method: 'POST',
    body: JSON.stringify({ email, senha }),
  });
}

export type Resposta = {
  id: number;
  respostas: Record<string, unknown>;
  latitude: number | null;
  longitude: number | null;
  [campo: string]: unknown;
};

export async function listarRespostas(): Promise<Resposta[]> {
  const token = await lerToken();

  return request<Resposta[]>('/respostas', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

/* ---------- Questionário (sem login) ---------- */

export async function enviarRespostas(
  respostas: Record<string, unknown>,
  latitude?: number,
  longitude?: number
): Promise<Resposta> {
  return request<Resposta>('/respostas', {
    method: 'POST',
    body: JSON.stringify({ respostas, latitude, longitude }),
  });
}

/* ---------- Pedidos de cadastro (só administradoras) ---------- */

export type Pendente = {
  id: number,
  email: string;
  [campo: string]: unknown;
};

async function cabecalhoComToken(): Promise<Record<string, string>> {
  const token = await lerToken();
  return { Authorization: `Bearer ${token}` };
}

export async function listarPendentes(): Promise<Pendente[]> {
  return request<Pendente[]>('/pesquisadoras/pendentes', {
    headers: await cabecalhoComToken(),
  })
}

export async function aprovarPesquisadora(id: number): Promise<void> {
  await request(`/pesquisadoras/${id}/aprovar`, {
    method: 'POST',
    headers: await cabecalhoComToken(),
  })
}

export async function recusarPesquisadora(id: number): Promise<void> {
  await request(`/pesquisadoras/${id}/recusar`, {
    method: 'DELETE',
    headers: await cabecalhoComToken(),
  })
}