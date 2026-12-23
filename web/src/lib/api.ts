import { readRoute } from './route';

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type AuthRequiredListener = (message: string, studio: string) => void;

const authRequiredListeners = new Set<AuthRequiredListener>();

export function onAuthRequired(listener: AuthRequiredListener) {
  authRequiredListeners.add(listener);
  return () => void authRequiredListeners.delete(listener);
}

export async function api<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = opts.body instanceof FormData ? {} : { 'Content-Type': 'application/json' };
  const { studio } = readRoute();
  if (studio) headers['X-Studio-Code'] = studio;
  const res = await fetch(path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && data.code === 'AUTH_REQUIRED') {
      authRequiredListeners.forEach((listener) => listener(data.error, studio));
      // 안내는 리스너가 맡으므로 호출부가 같은 문구를 다시 띄우지 않게 메시지를 비운다
      throw new ApiError('', res.status, data.code);
    }
    throw new ApiError(data.error || '요청을 처리하지 못했어요.', res.status, data.code);
  }
  return data as T;
}
