export const API_URL = (import.meta.env.VITE_API_URL ?? '/v1').replace(/\/$/, '')
export const CDN_URL = (import.meta.env.VITE_CDN_URL ?? 'http://localhost:45089').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

async function request<T>(base: string, method: Method, path: string, body?: unknown, init?: RequestInit): Promise<T> {
  const res = await fetch(base + path, {
    method,
    credentials: 'include',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    ...init,
  })
  if (res.status === 204) return undefined as T
  const text = await res.text()
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error
    throw new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.message ?? res.statusText)
  }
  return data as T
}

export const api = {
  get: <T>(path: string) => request<T>(API_URL, 'GET', path),
  post: <T>(path: string, body?: unknown) => request<T>(API_URL, 'POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>(API_URL, 'PUT', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>(API_URL, 'PATCH', path, body),
  del: <T = void>(path: string) => request<T>(API_URL, 'DELETE', path),
}

export const cdn = {
  get: <T>(path: string) => request<T>(CDN_URL, 'GET', path, undefined, { credentials: 'omit' }),
}

export function errMsg(e: unknown): string {
  if (e instanceof ApiError) return `${e.code}: ${e.message}`
  if (e instanceof Error) return e.message
  return String(e)
}
