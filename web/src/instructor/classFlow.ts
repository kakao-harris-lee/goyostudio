import { api } from '../lib/api';
import { dateText, wdText, WEEKDAYS, won } from '../lib/format';
import type { ClassRow } from '../lib/types';
import type { Flow, Step } from './flow';
import { dateAfter, intInRange, YES_NO } from './stepParts';

const CLASS_STEPS: Step[] = [
  { key: 'title', label: '수업명', title: '수업 이름을 알려 주세요', hint: '예: 저녁 바레 코어', kind: 'text', maxlength: 40 },
  {
    key: 'repeat',
    label: '반복',
    title: '매주 반복하는 수업인가요?',
    kind: 'choice',
    options: [
      [true, '매주 반복'],
      [false, '하루만'],
    ],
    show: (v) => (v ? '매주 반복' : '하루만'),
  },
  {
    key: 'one_off_date',
    label: '날짜',
    title: '언제 열어요?',
    kind: 'date',
    when: (d) => d.repeat === false,
    check: (v) => (v >= dateAfter(0) ? '' : '오늘 이후 날짜를 골라 주세요.'),
    show: dateText,
  },
  {
    key: 'weekdays',
    label: '요일',
    title: '무슨 요일에 열어요?',
    when: (d) => d.repeat !== false,
    hint: '묶음을 고르면 바로 넘어가요. 하나씩 고르려면 요일을 누른 뒤 [다음]을 눌러 주세요.',
    kind: 'multi',
    options: [
      ['1,2,3,4,5,6', '매일(월~토)'],
      ['1,3,5', '주 3회(월수금)'],
      ['2,4', '주 2회(화목)'],
      ['6,7', '주말'],
    ],
    items: WEEKDAYS.slice(1).map((label, i) => [String(i + 1), label] as const),
    show: wdText,
    emptyError: '요일을 하나 이상 골라 주세요.',
  },
  {
    key: 'start_time',
    label: '시작 시간',
    title: '몇 시에 시작해요?',
    kind: 'preset',
    input: 'time',
    options: ['07:00', '10:00', '19:00'].map((t) => [t, t] as const),
    check: (v) => (/^\d{2}:\d{2}$/.test(v) ? '' : '시간을 확인해 주세요.'),
  },
  {
    key: 'duration_min',
    label: '수업 길이',
    title: '수업은 몇 분이에요?',
    kind: 'preset',
    input: 'number',
    num: true,
    options: [50, 60, 75, 90].map((n) => [n, `${n}분`] as const),
    check: intInRange(10, 600, '10~600분 사이로 입력해 주세요.'),
    show: (v) => `${v}분`,
  },
  {
    key: 'allow_trial',
    label: '1회 체험',
    title: '1회 체험 신청을 받을까요?',
    kind: 'choice',
    options: [...YES_NO('예, 받을게요')],
    show: (v) => (v ? '받음' : '안 받음'),
  },
  {
    key: 'capacity',
    label: '체험 자리',
    title: '체험을 몇 명까지 받을까요?',
    kind: 'preset',
    input: 'number',
    num: true,
    when: (d) => d.allow_trial,
    options: [4, 6, 8, 10].map((n) => [n, `${n}명`] as const),
    check: intInRange(1, 1000, '1~1000명 사이로 입력해 주세요.'),
    show: (v) => `${v}명`,
  },
  {
    key: 'trial_price',
    label: '체험비',
    title: '1회 체험비는 얼마예요?',
    kind: 'preset',
    input: 'number',
    num: true,
    when: (d) => d.allow_trial,
    options: [20000, 25000, 30000, 35000].map((n) => [n, won(n)] as const),
    check: intInRange(0, 10000000, '0~10,000,000원 사이로 입력해 주세요.'),
    show: won,
  },
];

export function classFlow(editing: ClassRow | undefined, onSaved: (message: string) => Promise<void>): Flow {
  if (editing) {
    return {
      key: `class:${editing.id}`,
      title: '수업 수정',
      draft: { ...editing, repeat: !editing.one_off_date },
      submitLabel: '저장',
      startAt: '_summary',
      steps: CLASS_STEPS.filter(
        (s) => !['repeat', 'one_off_date'].includes(s.key) && !(editing.one_off_date && s.key === 'weekdays'),
      ),
      submit: async (d) => {
        await api(`/api/classes/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            title: d.title,
            ...(editing.one_off_date ? {} : { weekdays: d.weekdays }),
            start_time: d.start_time,
            duration_min: d.duration_min,
            capacity: d.capacity,
            trial_price: d.trial_price,
            allow_trial: !!d.allow_trial,
          }),
        });
        await onSaved('수업을 저장했어요.');
      },
    };
  }
  return {
    key: 'class',
    title: '수업 개설',
    draft: { weekdays: '1,3,5' },
    steps: CLASS_STEPS,
    submitLabel: '수업 추가',
    submit: async (d) => {
      await api('/api/classes', {
        method: 'POST',
        body: JSON.stringify({
          title: d.title,
          ...(d.repeat ? { weekdays: d.weekdays } : { one_off_date: d.one_off_date }),
          start_time: d.start_time,
          duration_min: d.duration_min,
          capacity: d.capacity,
          trial_price: d.allow_trial ? d.trial_price : 25000,
          allow_trial: d.allow_trial,
        }),
      });
      await onSaved(`'${d.title}' 수업이 개설되었어요.`);
    },
  };
}
