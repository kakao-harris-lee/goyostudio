import { createElement } from 'react';
import { api, ApiError } from '../lib/api';
import { fmtPhone, isMobile } from '../lib/format';
import { PROVIDER_NAMES, type PendingSocial } from '../lib/social';
import type { Studio } from '../lib/types';
import { LegalLinks } from '../shared/LegalLinks';
import type { Flow } from './flow';

const VERIFY_CHANNELS = [
  ['instagram', '인스타그램', '인스타그램 프로필', '예: https://www.instagram.com/goyo_studio'],
  ['naver', '네이버 플레이스', '네이버 플레이스', '예: https://naver.me/abc123'],
  ['kakao', '카카오맵', '카카오맵 장소', '예: https://place.map.kakao.com/12345678'],
  ['blog', '블로그', '블로그', '예: https://blog.naver.com/goyo_studio'],
  ['facebook', '페이스북', '페이스북 페이지', '예: https://www.facebook.com/goyo.studio'],
  ['etc', '그 밖의 홈페이지', '홈페이지', 'https://로 시작하는 주소예요.'],
] as const;

export const linkCheck = (v: string) =>
  /^https:\/\/[^\s\x00-\x1f\x7f]+$/.test(v) && v.length <= 300 ? '' : 'https://로 시작하는 주소를 300자 이내로 입력해 주세요.';

const SOCIAL_REFUSALS: Record<string, (name: string) => string> = {
  SOCIAL_EXPIRED: (name) => `${name} 로그인 시간이 지났어요. 연결 없이 만들 수 있어요. 만든 뒤 설정에서 연결해 주세요.`,
  SOCIAL_TAKEN: (name) => `이 ${name} 계정은 다른 스튜디오에 연결돼 있어요. 연결 없이 만들 수 있어요.`,
};

export const createStudioFlow = (
  onCreated: (studio: Studio) => void,
  social?: PendingSocial,
  linkRefused?: boolean,
  onLinkRefused?: () => void,
): Flow => ({
  key: 'create',
  title: '스튜디오 만들기',
  draft: { name: '', code: '', owner_email: social?.email ?? '', password: '', password2: '', owner_phone: '', verify_kinds: '', terms_agreed: false },
  noSummary: true,
  submitLabel: '스튜디오 만들기',
  steps: [
    { key: 'name', title: '스튜디오 이름을 알려 주세요', hint: '예: 고요 필라테스', kind: 'text', maxlength: 60 },
    {
      key: 'code',
      title: '스튜디오 코드를 정해 주세요',
      hint: '영문 소문자·숫자·하이픈 3~30자예요. QR·공유 링크에 들어가며 만든 뒤에는 바꿀 수 없어요.',
      kind: 'text',
      maxlength: 30,
      check: (v) => (/^[a-z0-9-]{3,30}$/.test(v.toLowerCase()) ? '' : '영문 소문자·숫자·하이픈 3~30자로 입력해 주세요.'),
    },
    {
      key: 'owner_email',
      title: '로그인에 쓸 이메일을 알려 주세요',
      hint: '이 이메일과 비밀번호로 로그인해요. 수강생에게는 보이지 않아요.',
      kind: 'email',
      maxlength: 254,
      check: (v) =>
        /^[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v)
          ? ''
          : '이메일을 name@example.com 형식의 영문 주소로 입력해 주세요.',
    },
    {
      key: 'password',
      title: '비밀번호를 정해 주세요',
      hint: !social
        ? '8자 이상이에요.'
        : linkRefused
          ? `${PROVIDER_NAMES[social.provider]} 계정 연결 없이 만들어요. 비밀번호는 8자 이상이에요.`
          : `${PROVIDER_NAMES[social.provider]} 계정으로 로그인할 수 있게 연결돼요. 계정을 잃어도 들어올 수 있게 비밀번호도 정해 주세요. 8자 이상이에요.`,
      kind: 'password',
      maxlength: 128,
      check: (v) => (v.length >= 8 ? '' : '비밀번호는 8자 이상이어야 해요.'),
    },
    {
      key: 'password2',
      title: '비밀번호를 한 번 더 입력해 주세요',
      kind: 'password',
      maxlength: 128,
      check: (v, d) => (v === d.password ? '' : '비밀번호 확인이 일치하지 않아요.'),
    },
    {
      key: 'owner_phone',
      title: '강사님 휴대폰 번호를 알려 주세요',
      hint: '운영자가 본인 확인에만 쓰고 수강생에게는 보이지 않아요.',
      kind: 'tel',
      check: (v) => (isMobile(v) ? '' : '휴대폰 번호(010-1234-5678)로 입력해 주세요.'),
      show: fmtPhone,
    },
    {
      key: 'verify_kinds',
      title: '쓰고 있는 SNS·페이지를 골라 주세요',
      hint: '여러 곳이면 모두 골라 주세요. 없으면 고르지 않고 [다음]을 누르면 돼요. 운영자가 스튜디오 확인에만 쓰고 수강생에게는 보이지 않아요.',
      kind: 'multi',
      items: VERIFY_CHANNELS.map(([kind, label]) => [kind, label] as const),
      optional: true,
    },
    ...VERIFY_CHANNELS.map(([kind, , noun, hint]) => ({
      key: `verify_channel_${kind}`,
      when: (d: Record<string, string>) => d.verify_kinds.split(',').includes(kind),
      title: `${noun} 링크를 붙여 넣어 주세요`,
      hint,
      kind: 'text' as const,
      maxlength: 300,
      check: (v: string) =>
        linkCheck(v) || (/\p{C}/u.test(v) ? '보이지 않는 문자가 섞여 있어요. 지우고 다시 붙여 넣어 주세요.' : ''),
    })),
    {
      key: 'terms_agreed',
      title: '약관에 동의해 주세요',
      kind: 'consent',
      consent: {
        label: '[필수] 이용약관과 개인정보 처리방침에 동의해요',
        description: '수강생 개인정보를 스튜디오가 받고 고요 스튜디오에 보관을 맡기는 내용이 들어 있어요.',
        below: createElement(LegalLinks, { isNewTab: true }),
      },
      check: (v) => (v ? '' : '이용약관과 개인정보 처리방침에 동의해 주세요.'),
    },
  ],
  submit: async (d) => {
    const kinds = d.verify_kinds.split(',');
    const verify_channels = VERIFY_CHANNELS.filter(([kind]) => kinds.includes(kind)).map(
      ([kind]) => d[`verify_channel_${kind}`],
    );
    const link = !!social && !linkRefused;
    const body = {
      name: d.name,
      code: d.code.toLowerCase(),
      password: d.password,
      owner_email: d.owner_email,
      owner_phone: d.owner_phone,
      verify_channels,
      terms_agreed: d.terms_agreed,
      social: link || undefined,
    };
    try {
      const res = await api<{ studio: Studio }>('/api/studios', { method: 'POST', body: JSON.stringify(body) });
      onCreated(res.studio);
    } catch (e) {
      const reason = e instanceof ApiError && SOCIAL_REFUSALS[e.code ?? ''];
      if (!link || !reason) throw e;
      onLinkRefused?.();
      throw new Error(reason(PROVIDER_NAMES[social.provider]));
    }
  },
});
