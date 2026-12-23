import { Banner } from '@astryxdesign/core/Banner';
import { Token } from '@astryxdesign/core/Token';
import type { Member } from '../lib/types';

const COLORS = { NORMAL: 'green', EXPIRING: 'yellow', OVERDUE: 'red', PENDING: 'yellow', PAUSED: 'gray', CANCELLED: 'gray' } as const;

export function PassStatusToken({ status }: { status: Member['status'] }) {
  return <Token label={status.label} color={COLORS[status.state]} />;
}

export function CarryNotice({ status }: { status: Member['status'] }) {
  if (!status.carry_until) return null;
  const until = new Date(`${status.carry_until}T00:00:00`);
  return (
    <Banner
      status="info"
      title={`${until.getMonth() + 1}월 ${until.getDate()}일까지 재등록하면 남은 ${status.remain}회를 이어서 쓸 수 있어요.`}
    />
  );
}
