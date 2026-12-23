import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { qrPath } from '../lib/qr';
import { studioLink } from '../lib/templates';
import type { Studio } from '../lib/types';

const QR_TEXT = {
  qr: ['QR 출석', '카메라로 QR을 찍고 휴대폰 뒤 4자리로 출석하세요'],
  trial: ['1회 체험 신청', '카메라로 QR을 찍고 체험 수업을 신청하세요'],
  register: ['수강 등록 카드', '카메라로 QR을 찍고 등록 카드를 작성하세요'],
  about: ['스튜디오 소개', '카메라로 QR을 찍어 스튜디오 소개를 확인하세요'],
};

type Props = { studio: Studio; mode: keyof typeof QR_TEXT; onClose: () => void };

export function QrPoster({ studio, mode, onClose }: Props) {
  const isWide = useMediaQuery('(min-width: 768px)');
  const link = studioLink(mode, studio.code);
  const qr = qrPath(link);
  const [title, guide] = QR_TEXT[mode];
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} variant="fullscreen" padding={4}>
      <VStack gap={4} align="center">
        <Text weight="bold" color="accent">
          {studio.name}
        </Text>
        <Heading level={2}>{title}</Heading>
        {qr ? (
          <VStack width="100%" maxWidth={isWide ? '60vmin' : 320}>
            <svg viewBox={`0 0 ${qr.dim} ${qr.dim}`} width="100%" shapeRendering="crispEdges" role="img" aria-label={title}>
              <rect width={qr.dim} height={qr.dim} fill="white" />
              <path d={qr.path} fill="black" />
            </svg>
          </VStack>
        ) : (
          <Text color="secondary">QR을 만들 수 없는 링크예요.</Text>
        )}
        <Text justify="center">{guide}</Text>
        <Text type="supporting" color="secondary" wordBreak="break-all" justify="center">
          {link}
        </Text>
        <Button label="닫기" size="lg" onClick={onClose} />
      </VStack>
    </Dialog>
  );
}
