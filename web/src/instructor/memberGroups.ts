import type { InstructorMember } from '../lib/types';

export const MEMBER_FILTERS = [
  ['ALL', '전체'],
  ['NORMAL', '이용 중'],
  ['EXPIRING', '만료 임박'],
  ['OVERDUE', '만료'],
  ['PAUSED', '홀딩'],
  ['PENDING', '승인 대기'],
  ['DORMANT', '휴면'],
  ['CANCELLED', '수강권 취소'],
] as const;

export type MemberFilter = (typeof MEMBER_FILTERS)[number][0];

export const memberGroup = (m: InstructorMember) => (m.status.dormant ? 'DORMANT' : m.status.state);
