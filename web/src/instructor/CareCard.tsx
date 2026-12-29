import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { dateText } from '../lib/format';
import { renderTpl } from '../lib/templates';
import type { Dashboard, InstructorMember } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { DetailTip } from './DetailTip';
import { MessageBox } from './MessageBox';
import { useShare } from './useShare';

type Props = {
  dashboard: Dashboard;
  member: InstructorMember;
  tone: string;
  reload: () => Promise<void>;
  onExtend: () => void;
};

export function CareCard({ dashboard, member: m, tone, reload, onExtend }: Props) {
  const { send } = useShare();
  const [open, setOpen] = useState(false);
  const [, run] = useBusy(`contact:${dashboard.studio.code}:${m.id}`);
  const message = renderTpl(dashboard, 'CARE_OVERDUE', tone, {
    name: m.name,
    end_date: m.status.end_date,
    status_label: m.status.label,
    remain: m.status.remain_text,
  });
  // 기간은 넉넉한데 횟수가 적어 오른 회원은 「만료 임박 (D-20)」으로는 이유를 알 수 없다
  const isLowCount = m.status.state === 'EXPIRING' && m.status.days_left! > dashboard.studio.remind_days;
  // 배지가 길면 좁은 폭에서 카드가 두 줄이 된다. 만료 뒤의 잔여 횟수는 ⓘ에 있다
  const badge = isLowCount ? `잔여 ${m.status.remain_text}` : m.status.label.replace(/ \(잔여.*\)$/, '');
  const contact = (channel: 'SMS' | 'SHARE' | 'COPY') =>
    run(async () => {
      // 공유 창을 닫아도 연락 기록은 남았으므로 결과와 상관없이 다시 읽는다
      await send(channel, message, { phone: m.phone, memberId: m.id, reason: m.status.state });
      await reload();
    });

  return (
    <Card variant={m.contacted_today ? 'muted' : 'default'}>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="center" wrap="wrap">
          <HStack gap={1} align="center">
            <DetailTip
              label={m.name}
              lines={[`만료 ${dateText(m.status.end_date)}`, `잔여 ${m.status.remain_text}`]}>
              <Text weight="bold">{`${m.name} (${m.phone_last4})`}</Text>
            </DetailTip>
            <MoreMenu
              label={`${m.name} 메뉴`}
              size="sm"
              items={[
                { label: '문자로 안내', onClick: () => contact('SMS') },
                { label: '카톡 등으로 안내', onClick: () => contact('SHARE') },
                { label: '안내 문구 복사', onClick: () => contact('COPY') },
                { label: open ? '안내 문구 닫기' : '안내 문구 미리보기', onClick: () => setOpen(!open) },
                { type: 'divider' },
                { label: '수강권 연장', onClick: onExtend },
              ]}
            />
          </HStack>
          <HStack gap={2} align="center">
            {m.contacted_today && (
              <Text type="supporting" weight="bold">
                오늘 안내함
              </Text>
            )}
            <Token label={badge} color={m.status.state === 'OVERDUE' ? 'red' : 'yellow'} />
          </HStack>
        </HStack>
        {open && <MessageBox message={message} />}
      </VStack>
    </Card>
  );
}
