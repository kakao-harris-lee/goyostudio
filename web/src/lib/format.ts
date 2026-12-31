import type { StudioAddress } from './types';
export const PAY_LABELS = { TRANSFER: '계좌이체', CARD: '카드', CASH: '현금' };

export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const thisMonth = () => isoDate(new Date()).slice(0, 7);

export const shiftedMonth = (month: string, delta: number) => {
  const [y, m] = month.split('-').map(Number);
  return isoDate(new Date(y, m - 1 + delta, 1)).slice(0, 7);
};

export const monthDay = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

export function dateText(iso: string) {
  if (!/^\d{4}-\d{2}-\d{2}/.test(iso)) return iso;
  const year = iso.slice(0, 4);
  const day = `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
  return year === String(new Date().getFullYear()) ? day : `${year}년 ${day}`;
}

export const timeText = (at: string) => `${dateText(at)} ${at.slice(11, 16)}`;

export function monthText(month: string) {
  const [year, m] = month.split('-').map(Number);
  return year === new Date().getFullYear() ? `${m}월` : `${year}년 ${m}월`;
}

export const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

export function fmtPhone(value: string) {
  let d = value.replace(/\D/g, '');
  if (d.startsWith('82') && d[2] === '1') d = `0${d.slice(2)}`;
  d = d.slice(0, 11);
  if (d.startsWith('02'))
    return d.length < 3 ? d : d.length < 9 ? `02-${d.slice(2)}` : `02-${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
  if (d.length <= 3) return d;
  if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
  return d.length === 11
    ? `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`
    : `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

const PHONE_CHARS = /^[0-9 ()+.-]*$/;

export function isMobile(value: string) {
  if (!PHONE_CHARS.test(value)) return false;
  let d = value.replace(/\D/g, '');
  if (d.startsWith('82') && d[2] === '1') d = `0${d.slice(2)}`;
  return /^01\d{8,9}$/.test(d);
}

export function isPhone(value: string) {
  if (!PHONE_CHARS.test(value)) return false;
  return /^0\d{8,10}$/.test(value.replace(/\D/g, '').replace(/^82/, '0'));
}

export const addressLine = (a: StudioAddress) =>
  [a.road || a.jibun, a.detail, a.building && `(${a.building})`].filter(Boolean).join(' ');

export const WEEKDAYS = ['', '월', '화', '수', '목', '금', '토', '일'];

export function wdText(csv: string) {
  const days = csv
    .split(',')
    .map((x) => Number(x.trim()))
    .filter(Boolean)
    .sort((a, b) => a - b);
  if (days.join(',') === '1,2,3,4,5,6') return '매일(월~토)';
  if (days.join(',') === '1,2,3,4,5') return '평일(월~금)';
  return days.map((n) => WEEKDAYS[n] || '').join('·');
}
