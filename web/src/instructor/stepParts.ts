export const intInRange = (low: number, high: number, message: string) => (v: number) =>
  Number.isInteger(v) && v >= low && v <= high ? '' : message;

export function dateAfter(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const YES_NO = (label: string) =>
  [
    [true, label],
    [false, '아니요'],
  ] as const;
