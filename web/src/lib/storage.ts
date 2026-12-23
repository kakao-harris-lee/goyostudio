export const LAST_STUDIO_KEY = 'goyo_last_studio';
export const RECENT_STUDIOS_KEY = 'goyo_recent_studios';

export type RecentStudio = { code: string; name: string };

export function storeGet<T>(key: string): T | null {
  try {
    return JSON.parse(localStorage.getItem(key)!);
  } catch {
    return null;
  }
}

export function storeSet(key: string, value: unknown) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 저장이 막힌 브라우저(사생활 보호 모드 등)에서도 화면은 그대로 동작해야 한다
  }
}

export const studioKey = (
  base: 'goyo_trial' | 'goyo_register' | 'goyo_last_member' | 'goyo_qr_opened',
  code: string,
) => `${base}:${code}`;

export function recentStudios(): RecentStudio[] {
  const list = storeGet<RecentStudio[]>(RECENT_STUDIOS_KEY);
  return Array.isArray(list) ? list.filter((r) => r?.code) : [];
}
