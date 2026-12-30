import { Button } from '@astryxdesign/core/Button';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { qrPath } from '../lib/qr';
import { studioLink } from '../lib/templates';
import type { About, Studio } from '../lib/types';

const QR_TEXT = {
  qr: ['QR 출석', '카메라로 QR을 찍고 휴대폰 뒤 4자리로 출석하세요'],
  trial: ['1회 체험 신청', '카메라로 QR을 찍고 체험 수업을 신청하세요'],
  register: ['수강 등록 카드', '카메라로 QR을 찍고 등록 카드를 작성하세요'],
  about: ['스튜디오 소개', '카메라로 QR을 찍어 스튜디오 소개를 확인하세요'],
};

export function QrCode({ link, label }: { link: string; label: string }) {
  const qr = qrPath(link);
  if (!qr) return <Text color="secondary">QR을 만들 수 없는 링크예요.</Text>;
  return (
    <svg viewBox={`0 0 ${qr.dim} ${qr.dim}`} width="100%" shapeRendering="crispEdges" role="img" aria-label={label}>
      <rect width={qr.dim} height={qr.dim} fill="white" />
      <path d={qr.path} fill="black" />
    </svg>
  );
}

type Props = { studio: Studio; mode: keyof typeof QR_TEXT; print?: boolean; onClose: () => void };

export function QrPoster({ studio, mode, print, onClose }: Props) {
  const isWide = useMediaQuery('(min-width: 768px)');
  const link = studioLink(mode, studio.code);
  const [title, guide] = QR_TEXT[mode];
  // undefined는 아직 모름, null은 로고가 없거나 불러오지 못함
  const [logo, setLogo] = useState<number | null>();
  const [logoLoaded, setLogoLoaded] = useState(false);
  const ready = logo === null || logoLoaded;

  useEffect(() => {
    let stale = false;
    api<About>('/api/public/about').then(
      (about) => !stale && setLogo(about.photos.logo),
      () => !stale && setLogo(null),
    );
    return () => {
      stale = true;
    };
  }, []);

  // 로고가 뜨기 전에 인쇄 창을 열면 로고 없이 인쇄된다
  useEffect(() => {
    if (!print || !ready) return;
    const timer = setTimeout(() => window.print());
    return () => clearTimeout(timer);
  }, [print, ready]);

  return (
    <Dialog
      isOpen
      onOpenChange={(open) => !open && onClose()}
      variant="fullscreen"
      padding={4}
      className="qr-poster"
    >
      {/* 포스터가 열려 있는 동안만 종이를 A4 한 장으로 잡고, 브라우저가 붙이는 머리글과 주소를 뺀다 */}
      <style>{'@page { size: A4 portrait; margin: 0; }'}</style>
      <VStack gap={4} align="center" className="qr-poster-sheet">
        <VStack gap={2} align="center" className="qr-poster-brand">
          {logo && (
            <img
              className="qr-poster-logo"
              src={`/api/public/photos/${logo}?studio=${encodeURIComponent(studio.code)}`}
              alt=""
              onLoad={() => setLogoLoaded(true)}
              onError={() => setLogo(null)}
            />
          )}
          <Text weight="bold" color="accent" className="qr-poster-name">
            {studio.name}
          </Text>
        </VStack>
        <Heading level={2} className="qr-poster-title">
          {title}
        </Heading>
        {/* 화면이 낮으면 QR을 줄여 인쇄와 닫기 버튼이 화면 밖으로 밀리지 않게 한다. 가로로 돌린 휴대폰에서는 더 줄이지 않고 스크롤한다 */}
        <VStack
          width="100%"
          maxWidth={`max(calc(var(--spacing-12) * 4), min(${isWide ? '60vmin' : '320px'}, calc(100dvh - var(--spacing-12) * 8)))`}
          className="qr-poster-code"
        >
          <QrCode link={link} label={title} />
        </VStack>
        <Text justify="center" className="qr-poster-guide">
          {guide}
        </Text>
        <Text type="supporting" color="secondary" wordBreak="break-all" justify="center" className="qr-poster-link">
          {link}
        </Text>
        <HStack gap={2} className="qr-poster-actions">
          <Button label="인쇄" size="lg" isDisabled={!ready} onClick={() => window.print()} />
          <Button label="닫기" size="lg" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
