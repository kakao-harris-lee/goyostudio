import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { renderTpl } from '../lib/templates';
import type { Dashboard, InstructorMember } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { MessageBox } from './MessageBox';
import { useShare } from './useShare';

type Props = { dashboard: Dashboard; member: InstructorMember; reload: () => Promise<void>; onExtend: () => void };

export function CareCard({ dashboard, member: m, reload, onExtend }: Props) {
  const { send } = useShare();
  const [tone, setTone] = useState('soft');
  const [, run] = useBusy(`contact:${dashboard.studio.code}:${m.id}`);
  const message = renderTpl(dashboard, 'CARE_OVERDUE', tone, {
    name: m.name,
    end_date: m.status.end_date,
    status_label: m.status.label,
    remain: m.status.remain_text,
  });
  const contact = (channel: 'SMS' | 'SHARE' | 'COPY') =>
    run(async () => {
      if (await send(channel, message, { phone: m.phone, memberId: m.id, reason: m.status.state })) await reload();
    });

  return (
    <Card variant={m.contacted_today ? 'muted' : 'default'}>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <Text weight="bold">{`${m.name} (${m.phone_last4})`}</Text>
          <Token label={m.status.label} color={m.status.state === 'OVERDUE' ? 'red' : 'yellow'} />
        </HStack>
        <Text type="supporting" color="secondary">
          {`만료 ${m.status.end_date} · 잔여 ${m.status.remain_text}`}
          {m.contacted_today && (
            <>
              {' · '}
              <Text type="supporting" weight="bold">
                오늘 안내함
              </Text>
            </>
          )}
        </Text>
        <HStack gap={2}>
          <ToggleButton label="부드럽게" isPressed={tone === 'soft'} onPressedChange={() => setTone('soft')} />
          <ToggleButton label="담백하게" isPressed={tone === 'plain'} onPressedChange={() => setTone('plain')} />
        </HStack>
        <MessageBox message={message} />
        <HStack gap={2} wrap="wrap">
          <Button label="문자" variant={m.contacted_today ? 'secondary' : 'primary'} onClick={() => contact('SMS')} />
          <Button label="카톡 공유" onClick={() => contact('SHARE')} />
          <Button label="복사" variant="ghost" onClick={() => contact('COPY')} />
          <Button label="+연장" variant="ghost" onClick={onExtend} />
        </HStack>
      </VStack>
    </Card>
  );
}
