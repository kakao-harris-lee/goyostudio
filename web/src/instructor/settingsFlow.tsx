import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { ReactNode } from 'react';
import { api } from '../lib/api';
import { addressLine, fmtPhone, isPhone, won } from '../lib/format';
import { renderTpl } from '../lib/templates';
import type { Dashboard, DashboardProduct, PassType } from '../lib/types';
import { linkCheck } from './createStudioFlow';
import type { Draft, Flow, Step } from './flow';
import { MessageBox } from './MessageBox';
import { intInRange, YES_NO } from './stepParts';

export const STUDIO_STEPS: Step[] = [
  { key: 'name', label: '스튜디오 이름', title: '스튜디오 이름을 알려 주세요', kind: 'text', maxlength: 60 },
  {
    key: 'instructor_name',
    label: '운영자 호칭',
    title: '수강생이 부를 운영자 호칭이 뭐예요?',
    hint: '예: 고요 원장, 김고요 선생님',
    kind: 'text',
    maxlength: 30,
  },
  {
    key: 'categories',
    label: '종목',
    title: '어떤 수업을 하세요?',
    kind: 'preset',
    input: 'text',
    maxlength: 60,
    optional: true,
    options: ['필라테스', '요가', '바레'].map((c) => [c, c] as const),
  },
  {
    key: 'phone',
    label: '연락처',
    title: '스튜디오 연락처를 알려 주세요',
    kind: 'tel',
    optional: true,
    check: (v) => (isPhone(v) ? '' : '전화번호(02-123-4567, 010-1234-5678)로 입력해 주세요.'),
    show: fmtPhone,
  },
  {
    key: 'phone_public',
    label: '연락처 공개',
    title: '수강생에게 연락처를 보여 줄까요?',
    hint: '켜면 소개 페이지와 내 수강권 화면에 전화·문자 버튼이 나와요.',
    kind: 'choice',
    options: [...YES_NO('예, 보여 줄게요')],
    show: (v) => (v ? '공개' : '비공개'),
  },
  {
    key: 'address',
    label: '주소',
    title: '스튜디오 주소를 알려 주세요',
    hint: '소개 페이지의 찾아오시는 길과 안내 문자의 {studio_address}에 보여요.',
    kind: 'address',
    optional: true,
    show: addressLine,
  },
  {
    key: 'studio_guide',
    label: '위치·주차·복장 안내',
    title: '위치·주차·복장 안내를 적어 주세요',
    hint: '안내 문자의 {studio_guide}와 스튜디오 소개 페이지에 보여요.',
    kind: 'textarea',
    maxlength: 500,
    optional: true,
  },
  {
    key: 'bank_name',
    label: '은행',
    title: '송금받을 은행을 골라 주세요',
    kind: 'preset',
    input: 'text',
    maxlength: 20,
    optional: true,
    options: [
      '카카오뱅크',
      '토스뱅크',
      '케이뱅크',
      '국민',
      '신한',
      '우리',
      '하나',
      '농협',
      '기업',
      '우체국',
      '새마을금고',
      'SC제일',
    ].map((b) => [b, b] as const),
  },
  {
    key: 'bank_account',
    label: '계좌번호',
    title: '계좌번호를 입력해 주세요',
    kind: 'text',
    digits: true,
    maxlength: 16,
    optional: true,
    check: (v) => (/^\d{7,16}$/.test(v) ? '' : '계좌번호는 숫자 7~16자리로 입력해 주세요.'),
  },
  {
    key: 'bank_holder',
    label: '예금주',
    title: '예금주 이름을 입력해 주세요',
    kind: 'text',
    maxlength: 30,
    optional: (d) => !d.bank_account,
    emptyError: '예금주를 입력해 주세요.',
  },
  {
    key: 'toss_link_enabled',
    label: '토스 송금 버튼',
    title: '토스 바로 송금 버튼을 보여 줄까요?',
    hint: '계좌 복사는 항상 보여요.',
    kind: 'choice',
    options: [...YES_NO('예, 보여 줄게요')],
    show: (v) => (v ? '표시' : '숨김'),
  },
  {
    key: 'kakaopay_url',
    label: '카카오페이 링크',
    title: '카카오페이 송금 링크가 있나요?',
    hint: 'https://qr.kakaopay.com/...',
    kind: 'text',
    maxlength: 300,
    optional: true,
    check: (v) =>
      /^https:\/\/(qr|link)\.kakaopay\.com\/[A-Za-z0-9._~/?=&%-]*$/.test(v)
        ? ''
        : 'https://qr.kakaopay.com/ 또는 https://link.kakaopay.com/ 으로 시작하는 주소를 입력해 주세요.',
  },
  {
    key: 'cash_receipt_enabled',
    label: '현금영수증 발급 관리',
    title: '현금영수증 발급을 관리할까요?',
    hint: '사용하면 10만 원 이상 계좌이체·현금 결제마다 할 일에 발급 카드가 남아요.',
    kind: 'choice',
    options: [
      [true, '사용'],
      [false, '미사용'],
    ],
    show: (v) => (v ? '사용' : '미사용'),
  },
  {
    key: 'grace_days',
    label: '재등록 유예 기간',
    title: '만료 후 며칠까지 남은 횟수를 이어 줄까요?',
    hint: '이 기간 안에 재등록하면 남은 횟수가 새 수강권에 더해져요. 0이면 만료일에 바로 소멸해요.',
    kind: 'preset',
    input: 'number',
    num: true,
    options: [0, 3, 7, 14].map((n) => [n, `${n}일`] as const),
    check: intInRange(0, 365, '0~365 사이의 정수로 입력해 주세요.'),
    show: (v) => `${v}일`,
  },
  {
    key: 'remind_days',
    label: '만료 임박 기준',
    title: '만료 며칠 전부터 알려 드릴까요?',
    kind: 'preset',
    input: 'number',
    num: true,
    options: [3, 5, 7, 10].map((n) => [n, `${n}일`] as const),
    check: intInRange(0, 60, '0~60 사이의 정수로 입력해 주세요.'),
    show: (v) => `${v}일`,
  },
  {
    key: 'remind_count',
    label: '잔여 임박 기준',
    title: '잔여 몇 회부터 알려 드릴까요?',
    kind: 'preset',
    input: 'number',
    num: true,
    options: [1, 2, 3].map((n) => [n, `${n}회`] as const),
    check: intInRange(0, 50, '0~50 사이의 정수로 입력해 주세요.'),
    show: (v) => `${v}회`,
  },
  {
    key: 'renewal_guide',
    label: '연장 기준 안내',
    title: '재등록 안내 문구를 적어 주세요',
    kind: 'textarea',
    maxlength: 300,
    optional: true,
  },
  {
    key: 'hold_guide',
    label: '홀딩 규칙',
    title: '홀딩(일시정지) 규칙을 적어 주세요',
    hint: '300자까지예요. 내 수강권 화면에 보여요.',
    kind: 'textarea',
    maxlength: 300,
    optional: true,
    placeholder: '수강권 1개당 1회, 최대 2주까지 가능해요. 하루 전까지 알려 주세요.',
    check: (v) => (v.length <= 300 ? '' : '300자 이내로 입력해 주세요.'),
  },
];

const introText = (key: string, label: string, title: string, max: number, kind: 'text' | 'textarea'): Step => ({
  key,
  label,
  title,
  hint: `${max}자까지예요.`,
  kind,
  maxlength: max,
  optional: true,
  check: (v) => (v.length <= max ? '' : `${max}자 이내로 입력해 주세요.`),
});

const introLink = (key: string, label: string, title: string): Step => ({
  key,
  label,
  title,
  hint: 'https://로 시작하는 주소예요.',
  kind: 'text',
  maxlength: 300,
  optional: true,
  check: linkCheck,
});

export const INTRO_STEPS: Step[] = [
  introText('intro_tagline', '한 줄 소개', '스튜디오를 한 줄로 소개해 주세요', 60, 'text'),
  introText('intro_studio', '스튜디오 소개글', '스튜디오를 소개해 주세요', 1000, 'textarea'),
  introText('intro_instructor', '운영자 소개글', '운영자를 소개해 주세요', 1000, 'textarea'),
  introLink('link_instagram', '인스타그램', '인스타그램 주소가 있나요?'),
  introLink('link_kakao', '카카오톡 채널', '카카오톡 채널 주소가 있나요?'),
  introLink('link_map', '지도', '지도 링크가 있나요?'),
];

const PAYEE_KEYS = ['bank_name', 'bank_account', 'bank_holder', 'bank_info', 'kakaopay_url'];

export function settingsFlow(
  dashboard: Dashboard,
  field: string | undefined,
  onSaved: (message: string) => Promise<void>,
): Flow {
  const { studio, today } = dashboard;
  const current = studio as unknown as Draft;
  const payeePassword: Step = {
    key: 'current_password',
    label: '현재 비밀번호',
    title: '송금 받는 곳을 바꾸려면 현재 비밀번호를 입력해 주세요',
    kind: 'password',
    maxlength: 128,
    hidden: true,
    when: (d) => PAYEE_KEYS.some((k) => (d[k] ?? '') !== (current[k] ?? '')),
  };
  const steps = !field
    ? [...STUDIO_STEPS.filter((s) => s.key !== 'name'), payeePassword]
    : [
        ...[...STUDIO_STEPS, ...INTRO_STEPS].filter(
          (s) => s.key === field || (field === 'bank_account' && !studio.bank_holder && s.key === 'bank_holder'),
        ),
        ...(PAYEE_KEYS.includes(field) ? [payeePassword] : []),
      ];
  const save = async (d: Draft, message: string) => {
    await api('/api/studio', {
      method: 'POST',
      body: JSON.stringify(Object.fromEntries(steps.map((s) => [s.key, d[s.key]]))),
    });
    await onSaved(message);
  };
  const draft = { ...studio, phone: fmtPhone(studio.phone ?? '') };

  if (field) {
    return {
      key: `settingsEdit:${field}`,
      title: `${steps[0].label} 수정`,
      draft,
      steps,
      noSummary: true,
      submitLabel: '저장',
      submit: (d) => save(d, '저장됐어요.'),
    };
  }
  return {
    key: 'settings',
    title: '스튜디오 설정',
    draft,
    steps,
    submitLabel: '저장하고 완료',
    summaryExtra: (d): ReactNode => (
      <VStack gap={2}>
        <Text weight="semibold">만료 안내 말투 미리보기</Text>
        {[
          ['soft', '부드럽게'],
          ['plain', '담백하게'],
        ].map(([tone, label]) => (
          <VStack key={tone} gap={1}>
            <Text type="supporting" color="secondary">
              {label}
            </Text>
            <MessageBox
              message={renderTpl(dashboard, 'CARE_OVERDUE', tone, {
                name: '김고요',
                studio: d.name,
                end_date: today,
                status_label: '만료 임박',
                remain: '2회',
              })}
            />
          </VStack>
        ))}
      </VStack>
    ),
    submit: (d) => save(d, '스튜디오 설정이 완료됐어요!'),
  };
}

const PASS_TYPE_LABELS: Record<PassType, string> = { BOTH: '횟수권', WEEKLY: '주 N회권', PERIOD: '기간권' };

const PRODUCT_STEPS: Step[] = [
  {
    key: 'pass_type',
    label: '유형',
    title: '어떤 수강권이에요?',
    hint: '횟수권은 정해진 횟수만큼, 주 N회권은 일주일에 N번까지, 기간권은 기간 동안 자유롭게 다녀요.',
    kind: 'choice',
    options: Object.entries(PASS_TYPE_LABELS),
    show: (v: PassType) => PASS_TYPE_LABELS[v],
  },
  {
    key: 'title',
    label: '이름',
    title: '수강권 이름을 알려 주세요',
    hint: '예: 10회권 (20자까지)',
    kind: 'text',
    maxlength: 20,
    check: (v) => (v.length <= 20 ? '' : '이름은 20자까지예요.'),
  },
  {
    key: 'total_count',
    label: '횟수',
    title: '몇 회권이에요?',
    kind: 'preset',
    input: 'number',
    num: true,
    when: (d) => d.pass_type === 'BOTH',
    options: [10, 20, 30].map((n) => [n, `${n}회`] as const),
    check: intInRange(1, 999, '1~999 사이 정수로 입력해 주세요.'),
    show: (v) => `${v}회`,
  },
  {
    key: 'weekly_limit',
    label: '주당 횟수',
    title: '일주일에 몇 번이에요?',
    kind: 'preset',
    input: 'number',
    num: true,
    when: (d) => d.pass_type === 'WEEKLY',
    options: [2, 3, 5].map((n) => [n, `주 ${n}회`] as const),
    check: intInRange(1, 7, '1~7 사이 정수로 입력해 주세요.'),
    show: (v) => `주 ${v}회`,
  },
  {
    key: 'days',
    label: '기간',
    title: '며칠 동안 쓸 수 있어요?',
    kind: 'preset',
    input: 'number',
    num: true,
    options: [30, 60, 90].map((n) => [n, `${n}일`] as const),
    check: intInRange(1, 730, '1~730일 사이 정수로 입력해 주세요.'),
    show: (v) => `${v}일`,
  },
  {
    key: 'price',
    label: '가격',
    title: '가격은 얼마예요?',
    kind: 'preset',
    input: 'number',
    num: true,
    options: [140000, 180000, 220000].map((n) => [n, won(n)] as const),
    check: intInRange(1000, 10000000, '1,000원~10,000,000원 사이로 입력해 주세요.'),
    show: won,
  },
];

export const productSummary = (p: DashboardProduct) =>
  [
    p.pass_type === 'BOTH' ? `${p.total_count}회` : p.pass_type === 'WEEKLY' ? `주 ${p.weekly_limit}회` : '',
    `${p.days}일`,
    won(p.price),
  ]
    .filter(Boolean)
    .join(' · ');

export const productBody = (p: Draft, isActive?: boolean) =>
  JSON.stringify({
    title: p.title,
    pass_type: p.pass_type,
    days: p.days,
    price: p.price,
    is_active: isActive,
    ...(p.pass_type === 'BOTH' ? { total_count: p.total_count } : {}),
    ...(p.pass_type === 'WEEKLY' ? { weekly_limit: p.weekly_limit } : {}),
  });

export function productFlow(
  editing: DashboardProduct | undefined,
  onSaved: (message: string) => Promise<void>,
  footer?: ReactNode,
): Flow {
  return {
    key: editing ? `product:${editing.id}` : 'product',
    title: editing ? '수강권 수정' : '수강권 추가',
    draft: editing ? { ...editing } : {},
    steps: PRODUCT_STEPS,
    submitLabel: editing ? '저장' : '수강권 추가',
    startAt: editing ? '_summary' : undefined,
    summaryFooter: footer,
    submit: async (d) => {
      await api(editing ? `/api/products/${editing.id}` : '/api/products', {
        method: editing ? 'PUT' : 'POST',
        body: productBody(d),
      });
      await onSaved(editing ? '수강권을 저장했어요.' : `'${d.title}' 수강권을 추가했어요.`);
    },
  };
}
