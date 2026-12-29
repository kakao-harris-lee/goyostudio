import { Button } from '@astryxdesign/core/Button';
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
  const contact = (channel: 'SMS' | 'SHARE' | 'COPY') =>
    run(async () => {
      // 공유 창을 닫아도 연락 기록은 남았으므로 결과와 상관없이 다시 읽는다
      await send(channel, message, { phone: m.phone, memberId: m.id, reason: m.status.state });
      await reload();
    });

  return (
    <Card variant={m.contacted_today ? 'muted' : 'default'}>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start" wrap="wrap">
          <DetailTip
            label={m.name}
            lines={[`만료 ${dateText(m.status.end_date)}`, `잔여 ${m.status.remain_text}`]}>
            <Text weight="bold">{`${m.name} (${m.phone_last4})`}</Text>
          </DetailTip>
          <HStack gap={2} align="center">
            {m.contacted_today && (
              <Text type="supporting" weight="bold">
                오늘 안내함
              </Text>
            )}
            <Token label={m.status.label} color={m.status.state === 'OVERDUE' ? 'red' : 'yellow'} />
          </HStack>
        </HStack>
        {open && <MessageBox message={message} />}
        <HStack gap={2} wrap="wrap">
          <Button label={`${m.name} 문자`} variant={m.contacted_today ? 'secondary' : 'primary'} onClick={() => contact('SMS')}>
            문자
          </Button>
          <Button label={`${m.name} 연장`} variant="ghost" onClick={onExtend}>
            연장
          </Button>
          <MoreMenu
            label={`${m.name} 더보기`}
            items={[
              { label: '카톡 공유', onClick: () => contact('SHARE') },
              { label: '복사', onClick: () => contact('COPY') },
              { label: open ? '문구 접기' : '문구 보기', onClick: () => setOpen(!open) },
            ]}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
