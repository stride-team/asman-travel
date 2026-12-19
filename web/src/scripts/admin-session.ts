export type Role = 'admin' | 'editor' | 'manager';
export type Staff = {
  id: number;
  username: string;
  role: Role;
  active: boolean;
  createdAt: string;
  updatedAt: string;
};
export type SessionData = { user: Staff; csrfToken: string };
export type Session = SessionData & { controller: AbortController };
export type AdminRequest = <T>(path: string, method?: string, payload?: unknown) => Promise<T>;
export type MessageKind = 'success' | 'error' | 'pending';

export const roleLabels: Readonly<Record<Role, string>> = {
  admin: 'Администратор',
  editor: 'Редактор',
  manager: 'Менеджер',
};

export const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && Object.hasOwn(roleLabels, value);

export function isStaff(result: unknown): result is Staff {
  if (!result || typeof result !== 'object') return false;
  const user = result as Partial<Staff>;
  return Number.isSafeInteger(user.id) && Number(user.id) > 0 &&
    typeof user.username === 'string' && typeof user.active === 'boolean' && isRole(user.role);
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly fields: string[] = [],
    readonly code = '',
  ) {
    super('Admin API error');
  }
}

export function ensureSession(result: unknown): SessionData {
  if (!result || typeof result !== 'object') throw new ApiError(502);
  const data = result as Partial<SessionData>;
  if (!isStaff(data.user) || !data.user.active || typeof data.csrfToken !== 'string' || !data.csrfToken) {
    throw new ApiError(502);
  }
  return { user: data.user, csrfToken: data.csrfToken };
}

export const validPassword = (value: string): boolean =>
  Array.from(value).length >= 12 && new TextEncoder().encode(value).length <= 72;

export const validUsername = (value: string): boolean => /^[a-z0-9._-]{3,40}$/.test(value);

export async function adminFetch<T>(
  path: string, method = 'GET', payload?: unknown, signal?: AbortSignal, csrfToken?: string,
): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' });
  if (method !== 'GET' && method !== 'HEAD' && csrfToken) headers.set('X-CSRF-Token', csrfToken);
  const raw = payload instanceof Blob ? payload : null;
  if (payload !== undefined) headers.set('Content-Type', raw?.type ?? 'application/json');
  const timeout = AbortSignal.timeout(raw ? 30000 : 14000);
  const response = await fetch('/api/v1/admin' + path, {
    method, headers, body: raw ?? (payload === undefined ? undefined : JSON.stringify(payload)),
    mode: 'same-origin', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    referrerPolicy: 'no-referrer', signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const fields = data?.error?.fields;
    throw new ApiError(response.status, fields && typeof fields === 'object' ? Object.keys(fields) : [],
      typeof data?.error?.code === 'string' ? data.error.code : '');
  }
  if (response.status !== 204 && (!data || typeof data !== 'object')) throw new ApiError(502);
  return data as T;
}
