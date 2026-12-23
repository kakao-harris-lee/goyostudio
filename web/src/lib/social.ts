import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

export const PROVIDER_NAMES = { kakao: '카카오', naver: '네이버', google: '구글' };

export type Provider = keyof typeof PROVIDER_NAMES;
export type PendingSocial = { provider: Provider; email: string | null };
export type SocialStatus = { providers: Provider[]; linked?: { provider: Provider; linked_at: string }[] };

const RESULTS = ['signup', 'linked', 'taken', 'cancelled', 'failed'] as const;
type SocialResult = (typeof RESULTS)[number];

let arrived: SocialResult | null = null;

// 새로 고침이나 뒤로 가기로 같은 안내가 다시 뜨지 않게, 읽자마자 주소에서 지운다
export function captureSocialResult() {
  const url = new URL(location.href);
  const value = url.searchParams.get('social') as SocialResult;
  if (!url.searchParams.has('social')) return false;
  arrived = RESULTS.includes(value) ? value : null;
  url.searchParams.delete('social');
  history.replaceState(history.state, '', url);
  return true;
}

export const peekSocialResult = () => arrived;

export function clearSocialResult() {
  arrived = null;
}

export const dropPendingSocial = () => api('/api/auth/social/pending', { method: 'DELETE' }).catch(() => {});

export function useSocialStatus() {
  const [status, setStatus] = useState<SocialStatus | null>(null);
  const reload = useCallback(
    () =>
      api<SocialStatus>('/api/auth/social').then(setStatus, () => {
        // 소셜 로그인은 보조 수단이라, 읽지 못하면 영역을 감춘 채 둔다
      }),
    [],
  );
  useEffect(() => void reload(), [reload]);
  return [status, reload] as const;
}
