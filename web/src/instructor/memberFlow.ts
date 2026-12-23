import { api } from '../lib/api';
import { dateText, fmtPhone, isMobile } from '../lib/format';
import type { InstructorMember, PassType } from '../lib/types';
import { isEmpty, type Draft, type Flow, type Step } from './flow';
import { dateAfter, intInRange } from './stepParts';

const PASS_END_MAX_DAYS = 365 * 5;
const PASS_TYPE_LABELS: Record<PassType, string> = { BOTH: '횟수권', WEEKLY: '주 N회', PERIOD: '매일 자유' };

const endWithinRange = (v: string) =>
  v <= dateAfter(PASS_END_MAX_DAYS) ? '' : '만료일은 오늘 기준 5년 안으로 입력해 주세요.';

// Date는 2027-02-30 같은 없는 날짜를 다음 달로 넘긴다
const isRealDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso);
};

function parsePasted(d: Draft) {
  let rest: string = d.paste;
  const take = (re: RegExp) => {
    const m = rest.match(re);
    rest = rest.replace(re, ' ');
    return m;
  };
  const weekly = take(/주\s*(\d+)\s*회권?/);
  const count = take(/(\d+)\s*회권?/);
  const end = take(/\d{4}-\d{2}-\d{2}/);
  const tokens = rest.split(/\s+/).filter(Boolean);
  Object.assign(d, {
    phone: tokens.find((t) => /^01\d[\d-]{7,}$/.test(t)) || '',
    name: tokens.find((t) => /[^\d-]/.test(t)) || '',
    pass_type: weekly ? 'WEEKLY' : count ? 'BOTH' : undefined,
    weekly_limit: weekly ? Number(weekly[1]) : undefined,
    total_count: !weekly && count ? Number(count[1]) : undefined,
    end_date: end && isRealDate(end[0]) ? end[0] : undefined,
  });
}

const pastedDateError = (text: string) => {
  const found = text.match(/\d{4}[-./]\d{1,2}[-./]\d{1,2}/)?.[0];
  if (!found) return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(found) && isRealDate(found)
    ? endWithinRange(found)
    : `만료일(${found})을 2027-01-31처럼 실제 있는 날짜로 적어 주세요.`;
};

const NAME_STEP: Step = { key: 'name', label: '이름', title: '회원 이름을 알려 주세요', kind: 'text', maxlength: 30 };
const PHONE_STEP: Step = {
  key: 'phone',
  label: '연락처',
  title: '연락처를 입력해 주세요',
  kind: 'tel',
  check: (v) => (isMobile(v) ? '' : '휴대폰 번호(010-1234-5678)로 입력해 주세요.'),
};

const newMemberSteps = (): Step[] => [
  {
    key: 'paste',
    title: '한 줄로 붙여넣을까요?',
    hint: '예: 이수진 010-5555-7777 10회권 2027-01-31 — 없으면 건너뛰세요.',
    kind: 'text',
    optional: true,
    hidden: true,
    check: pastedDateError,
    parse: parsePasted,
  },
  NAME_STEP,
  PHONE_STEP,
  {
    key: 'pass_type',
    label: '수강권',
    title: '어떤 수강권이에요?',
    kind: 'choice',
    options: Object.entries(PASS_TYPE_LABELS),
    show: (v: PassType) => PASS_TYPE_LABELS[v],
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
    key: 'remaining_count',
    label: '남은 횟수',
    title: '남은 횟수는 몇 회예요?',
    hint: '새로 등록하는 회원이면 그대로 두세요.',
    kind: 'number',
    num: true,
    optional: true,
    when: (d) => d.pass_type === 'BOTH',
    check: (v, d) =>
      Number.isInteger(v) && v >= 0 && v <= (d.total_count ?? 10) ? '' : '0회 이상 총 횟수 이하로 입력해 주세요.',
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
    options: [2, 3].map((n) => [n, `주 ${n}회`] as const),
    check: intInRange(1, 7, '1~7 사이 정수로 입력해 주세요.'),
    show: (v) => `주 ${v}회`,
  },
  {
    key: 'end_date',
    label: '만료일',
    title: '만료일은 언제예요?',
    hint: '직접 고르면 [다음]을 눌러 주세요. 건너뛰면 30일 뒤로 정해져요.',
    kind: 'preset',
    input: 'date',
    optional: true,
    options: [30, 60, 90].map((n) => [dateAfter(n), `${n}일 뒤`] as const),
    check: endWithinRange,
    show: dateText,
  },
];

export function memberFlow(member: InstructorMember | undefined, onSaved: (message: string) => Promise<void>): Flow {
  if (!member) {
    return {
      key: 'member',
      title: '회원 등록',
      draft: {},
      steps: newMemberSteps(),
      submitLabel: '회원 등록',
      submit: async (d) => {
        await api('/api/members', {
          method: 'POST',
          body: JSON.stringify({
            name: d.name,
            phone: d.phone,
            pass_type: d.pass_type,
            total_count: d.total_count ?? 10,
            weekly_limit: d.weekly_limit ?? 2,
            end_date: d.end_date || '',
            ...(d.pass_type === 'BOTH' && !isEmpty(d.remaining_count) ? { remaining_count: d.remaining_count } : {}),
          }),
        });
        await onSaved(`${d.name}님이 등록됐어요.`);
      },
    };
  }
  const pass = !['PENDING', 'CANCELLED'].includes(member.status.state) ? member.pass : null;
  const total = pass?.pass_type === 'BOTH' ? pass.total_count! : null;
  const remaining = total === null ? undefined : total - pass!.used_count!;
  const endStep: Step = {
    key: 'end_date',
    label: '만료일',
    title: '만료일은 언제예요?',
    kind: 'date',
    check: endWithinRange,
    show: dateText,
  };
  const remainingStep: Step = {
    key: 'remaining_count',
    label: '남은 횟수',
    title: '남은 횟수는 몇 회예요?',
    kind: 'number',
    num: true,
    check: (v) => (Number.isInteger(v) && v >= 0 && v <= total! ? '' : `0회 이상 ${total}회 이하로 입력해 주세요.`),
    show: (v) => `${v}회`,
  };
  return {
    key: `member:${member.id}`,
    title: `${member.name}님 정보 수정`,
    startAt: '_summary',
    submitLabel: '저장',
    draft: {
      name: member.name,
      phone: fmtPhone(member.phone),
      memo: member.memo,
      end_date: pass?.end_date,
      remaining_count: remaining,
    },
    steps: [
      NAME_STEP,
      PHONE_STEP,
      {
        key: 'memo',
        label: '메모',
        title: '메모를 적어 주세요',
        kind: 'textarea',
        maxlength: 300,
        optional: true,
        note: member.health_agreed
          ? '건강 정보 수집에 동의한 회원이에요.'
          : '건강 정보 동의를 받지 않은 회원이에요. 건강 정보는 본인 동의를 받은 뒤에 적어 주세요.',
      },
      ...(pass ? [endStep] : []),
      ...(total !== null ? [remainingStep] : []),
    ],
    submit: async (d) => {
      await api(`/api/members/${member.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: d.name,
          phone: d.phone,
          memo: d.memo,
          ...(pass && d.end_date !== pass.end_date ? { end_date: d.end_date } : {}),
          ...(total !== null && d.remaining_count !== remaining ? { remaining_count: d.remaining_count } : {}),
        }),
      });
      await onSaved('회원 정보를 저장했어요.');
    },
  };
}
