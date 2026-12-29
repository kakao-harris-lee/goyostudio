import { useAnimator } from '@astryxdesign/core/hooks';
import { useRef } from 'react';

// 처리한 카드를 흐리게 한 뒤에 목록을 다시 읽어, 무엇이 빠졌는지 눈으로 따라갈 수 있게 한다
export function useLeave(reload: () => Promise<void>) {
  const ref = useRef<HTMLDivElement>(null);
  const animator = useAnimator(ref);
  const leave = async () => {
    await animator.animate({ opacity: 0 });
    await reload();
  };
  return { ref, leave };
}
