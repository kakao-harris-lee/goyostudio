import { useEffect, useLayoutEffect, useRef } from 'react';

const STAGGER_MS = 60;
const STAGGER_MAX = 5;

// 카드가 차례로 떠오른다. 화면 아래의 카드는 스크롤해서 보일 때 떠오른다.
// 자식 중 data-reveal이 붙은 격자는 격자 대신 그 안의 카드를 하나씩 센다.
// once면 처음 열 때만 떠올라, 검색어를 칠 때마다 목록이 움직이지 않는다
export function useReveal<T extends HTMLElement>({ once = false } = {}) {
  const ref = useRef<T>(null);
  const seen = useRef(new WeakSet<Element>());
  const waiting = useRef(new Map<Element, Animation>());
  const observer = useRef<IntersectionObserver>(undefined);
  const opened = useRef(false);

  useLayoutEffect(() => {
    if (!ref.current || (once && opened.current)) return;
    opened.current = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cards = [...ref.current.children]
      .flatMap((child) => (child.hasAttribute('data-reveal') ? [...child.children] : [child]))
      .filter((card) => card.tagName !== 'DIALOG' && !seen.current.has(card));
    if (!cards.length) return;

    observer.current ??= new IntersectionObserver((entries) => {
      entries
        .filter((entry) => entry.isIntersecting)
        .forEach(({ target }, i) => {
          observer.current?.unobserve(target);
          const animation = waiting.current.get(target);
          waiting.current.delete(target);
          animation?.effect?.updateTiming({ delay: Math.min(i, STAGGER_MAX) * STAGGER_MS });
          animation?.play();
        });
    });
    const tokens = getComputedStyle(ref.current);
    const duration = tokens.getPropertyValue('--duration-medium').trim();
    const timing: KeyframeAnimationOptions = {
      // 빌드가 300ms를 .3s로 줄여 쓴다
      duration: parseFloat(duration) * (duration.endsWith('ms') ? 1 : 1000),
      easing: tokens.getPropertyValue('--ease-entrance'),
      fill: 'backwards',
    };
    for (const card of cards) {
      seen.current.add(card);
      const animation = card.animate([{ opacity: 0, transform: 'translateY(16px)' }, {}], timing);
      animation.pause();
      waiting.current.set(card, animation);
      observer.current.observe(card);
    }
  });

  useEffect(
    () => () => {
      observer.current?.disconnect();
      observer.current = undefined;
      waiting.current.forEach((animation) => animation.cancel());
      waiting.current.clear();
      seen.current = new WeakSet();
      opened.current = false;
    },
    [],
  );
  return ref;
}
