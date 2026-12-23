import { isoDate } from '../lib/format';

export const intInRange = (low: number, high: number, message: string) => (v: number) =>
  Number.isInteger(v) && v >= low && v <= high ? '' : message;

export function dateAfter(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

export const YES_NO = (label: string) =>
  [
    [true, label],
    [false, '아니요'],
  ] as const;
