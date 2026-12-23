import type { Dashboard } from './types';

export const studioLink = (mode: 'qr' | 'trial' | 'register' | 'about' | 'pass', code: string) =>
  `${location.origin}/?mode=${mode}&studio=${encodeURIComponent(code)}`;

export function renderTpl(dashboard: Dashboard, code: string, tone: string, vars: Record<string, string>) {
  const { templates, studio } = dashboard;
  const found = templates.find((t) => t.code === code && t.tone === tone) ?? templates.find((t) => t.code === code);
  const body = found?.body ?? ((tone === 'plain' ? studio.msg_plain : studio.msg_soft) || '');
  const merged: Record<string, string | undefined> = {
    studio: studio.name,
    bank_info: studio.bank_info,
    studio_guide: studio.studio_guide || '',
    link: studioLink('register', studio.code),
    pass_link: studioLink('pass', studio.code),
    ...vars,
  };
  return body.replace(/\{([a-z_]+)\}/g, (token, key) => (Object.hasOwn(merged, key) ? (merged[key] ?? '-') : token));
}
