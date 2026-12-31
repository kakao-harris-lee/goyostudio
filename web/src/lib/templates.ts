import { addressLine, dateText } from './format';
import type { Dashboard } from './types';

export const baseUrl =
  document.querySelector<HTMLMetaElement>('meta[name="goyo-base-url"]')?.content || location.origin;

export const studioLink = (mode: 'qr' | 'trial' | 'register' | 'about' | 'pass', code: string) =>
  `${baseUrl}/${encodeURIComponent(code)}/${mode === 'qr' ? '' : mode}`;

export function renderTpl(dashboard: Dashboard, code: string, tone: string, vars: Record<string, string>) {
  const { templates, studio } = dashboard;
  const found = templates.find((t) => t.code === code && t.tone === tone) ?? templates.find((t) => t.code === code);
  return fillTpl(dashboard, found?.body ?? ((tone === 'plain' ? studio.msg_plain : studio.msg_soft) || ''), vars);
}

export function fillTpl(dashboard: Dashboard, body: string, vars: Record<string, string>) {
  const { studio } = dashboard;
  const merged: Record<string, string | undefined> = {
    studio: studio.name,
    bank_info: studio.bank_info,
    studio_guide: studio.studio_guide || '',
    studio_address: studio.address ? addressLine(studio.address) : '',
    link: studioLink('register', studio.code),
    pass_link: studioLink('pass', studio.code),
    ...vars,
  };
  for (const key of ['end_date', 'target_date']) if (merged[key]) merged[key] = dateText(merged[key]);
  // 문구가 상태를 괄호로 감싸므로 상태 안의 괄호는 푼다
  if (merged.status_label) merged.status_label = merged.status_label.replace(/ \((.+)\)$/, ' · $1');
  return body.replace(/\{([a-z_]+)\}/g, (token, key) => (Object.hasOwn(merged, key) ? (merged[key] ?? '-') : token));
}
