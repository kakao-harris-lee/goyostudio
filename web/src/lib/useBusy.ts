import { useRef, useState } from 'react';

export function useBusy() {
  // 상태만으로는 다시 그려지기 전의 두 번째 누름을 막지 못한다
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return [busy, run] as const;
}
