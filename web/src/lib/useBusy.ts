import { useSyncExternalStore } from 'react';

// 탭을 옮겨 부품이 다시 만들어져도 진행 중인 요청의 잠금은 남아야 한다
const pending = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useBusy(key: string) {
  const busy = useSyncExternalStore(subscribe, () => pending.has(key));
  const run = async (task: () => Promise<void>) => {
    if (pending.has(key)) return;
    pending.add(key);
    listeners.forEach((notify) => notify());
    try {
      await task();
    } finally {
      pending.delete(key);
      listeners.forEach((notify) => notify());
    }
  };
  return [busy, run] as const;
}
