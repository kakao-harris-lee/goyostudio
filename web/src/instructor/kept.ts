import { useState } from 'react';

// 탭을 옮겨도 남아야 하는 값. 회원 정보가 담길 수 있어 로그아웃·401·다른 스튜디오 진입 때 비운다
const kept = new Map<string, unknown>();

export const forgetKept = () => kept.clear();

export const readKept = <T>(key: string) => kept.get(key) as T | undefined;

export const keep = (key: string, value: unknown) => void kept.set(key, value);

export function useKept<T>(key: string, initial: T) {
  const [value, setValue] = useState(() => readKept<T>(key) ?? initial);
  const set = (next: T) => {
    keep(key, next);
    setValue(next);
  };
  return [value, set] as const;
}
