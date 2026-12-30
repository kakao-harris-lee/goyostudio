import { useAnimator } from '@astryxdesign/core/hooks';
import { useRef } from 'react';

export type Reload = (beforeShow?: () => Promise<void>) => Promise<void>;

// 처리한 카드를 흐리게 한 뒤에 새 목록으로 바꿔, 무엇이 빠졌는지 눈으로 따라갈 수 있게 한다.
// 목록을 받기 전에 흐리면 네트워크가 느릴 때 그 자리가 비어 보인다
export function useLeave(reload: Reload) {
  const ref = useRef<HTMLDivElement>(null);
  const animator = useAnimator(ref);
  const leave = () =>
    reload(async () => {
      await animator.animate({ opacity: 0 });
    });
  return { ref, leave };
}
