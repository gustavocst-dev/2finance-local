/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

const TOKEN_KEY = '2finance_auth_token';

export function getStoredToken(): string | null {
  try {
    const sessionToken = sessionStorage.getItem(TOKEN_KEY);
    if (sessionToken) return sessionToken;
  } catch {}
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null, keepConnected = true): void {
  for (const storage of ['localStorage', 'sessionStorage'] as const) {
    try {
      if (token && (storage === 'localStorage') === keepConnected) {
        window[storage].setItem(TOKEN_KEY, token);
      } else {
        window[storage].removeItem(TOKEN_KEY);
      }
    } catch (error) {
      console.error('Erro ao armazenar token:', error);
    }
  }
}

export async function apiRequest<T = any>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(endpoint, {
    ...options,
    headers,
  });

  const contentType = response.headers.get('content-type');
  const isJson = contentType && contentType.includes('application/json');
  const data = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const errorMsg =
      isJson && data?.error
        ? data.error
        : `Erro na requisição (${response.status}): ${response.statusText}`;
    throw new Error(errorMsg);
  }

  return data as T;
}
