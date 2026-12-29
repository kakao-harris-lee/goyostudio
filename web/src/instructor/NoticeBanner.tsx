import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { MessageBox } from './MessageBox';
import { useShare } from './useShare';

export type Notice = { title?: string; name: string; phone: string; msg: string };

export function NoticeBanner({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  const { send, copy } = useShare();
  const { phone, msg } = notice;
  return (
    <Card variant="muted">
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="center">
          <Text weight="bold" color="accent">
            {notice.title || `${notice.name}님 승인 완료`}
          </Text>
          <Button label="닫기" variant="ghost" onClick={onClose} />
        </HStack>
        <MessageBox message={msg} />
        <HStack gap={2} wrap="wrap">
          <Button label="문자로 안내" variant="primary" onClick={() => send('SMS', msg, { phone })} />
          <Button label="카톡 등으로 안내" onClick={() => send('SHARE', msg, { phone })} />
          <Button label="문구 복사" variant="ghost" onClick={() => copy(msg)} />
        </HStack>
      </VStack>
    </Card>
  );
}
