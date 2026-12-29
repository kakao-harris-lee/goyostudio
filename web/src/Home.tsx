import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { api } from './lib/api';
import { navigate, openLoginToLink } from './lib/route';
import {
  clearSocialResult,
  dropPendingSocial,
  peekSocialResult,
  PROVIDER_NAMES,
  type PendingSocial,
} from './lib/social';
import { useErrorToast } from './lib/useErrorToast';
import { LegalLinks } from './shared/LegalLinks';
import { loading } from './shared/LoadBoundary';
import { StudioFinder } from './student/StudioFinder';

const DEMO_STUDIO_CODE = 'goyo-jeju';

const FEATURES = [
  ['QR 출석', '수강생이 QR을 찍으면 남은 횟수와 만료일까지 바로 보여요.'],
  ['시간표와 수강권', '반복 수업, 휴강일, 횟수권과 기간권을 한곳에서 관리해요.'],
  ['체험과 재등록', '신청과 입금 확인 요청을 할 일 목록에서 처리해요.'],
];

const ARRIVAL_NOTES = {
  cancelled: '소셜 로그인을 취소했어요.',
  failed: '소셜 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요.',
};

type OwnStudio = { code: string; name: string };

type Props = {
  // 주소를 직접 연 때만 true를 한 번 준다. 앱 안에서 돌아온 홈은 그대로 보인다
  takeDirectVisit: () => boolean;
  onCreate: (social?: PendingSocial) => void;
  onLogin: () => void;
};

export function Home({ takeDirectVisit, onCreate, onLogin }: Props) {
  const showError = useErrorToast();
  const [finding, setFinding] = useState(false);
  const [arrival, setArrival] = useState(peekSocialResult);
  // undefined는 확인 중, null은 만료
  const [pending, setPending] = useState<PendingSocial | null>();
  // undefined는 확인 중, null은 로그인하지 않음
  const [own, setOwn] = useState<OwnStudio | null>();

  useEffect(clearSocialResult, []);

  useEffect(() => {
    let stale = false;
    api<{ studio: OwnStudio | null }>('/api/auth/session').then(
      ({ studio }) => {
        if (stale) return;
        if (takeDirectVisit() && studio) navigate({ studio: studio.code, mode: 'admin' }, true);
        else setOwn(studio);
      },
      () => {
        if (stale) return;
        // 확인에 실패한 방문도 써 버려야 로그인한 뒤 로고로 돌아온 홈이 관리 화면으로 튀지 않는다
        takeDirectVisit();
        setOwn(null);
      },
    );
    return () => {
      stale = true;
    };
  }, [takeDirectVisit]);

  useEffect(() => {
    if (arrival !== 'signup') return;
    api<PendingSocial | { provider: null }>('/api/auth/social/pending').then(
      (found) => setPending(found.provider ? found : null),
      (e) => {
        setArrival(null);
        showError((e as Error).message);
      },
    );
  }, [arrival, showError]);

  if (arrival === 'signup' && pending !== null) {
    if (!pending) return loading;
    const name = PROVIDER_NAMES[pending.provider];
    return (
      <VStack gap={4}>
        <Heading level={1}>{`이 ${name} 계정에 연결된 스튜디오가 없어요`}</Heading>
        <VStack gap={2}>
          <Button
            label="새 스튜디오 만들기"
            variant="primary"
            size="lg"
            onClick={() => {
              setArrival(null);
              onCreate(pending);
            }}
          />
          <Button
            label="이미 스튜디오가 있어요"
            size="lg"
            onClick={() => {
              dropPendingSocial();
              setArrival(null);
              openLoginToLink(pending.provider);
            }}
          />
          <Button
            label="처음으로"
            variant="ghost"
            size="lg"
            onClick={() => {
              dropPendingSocial();
              setArrival(null);
            }}
          />
        </VStack>
      </VStack>
    );
  }

  const note =
    arrival === 'signup'
      ? '시간이 지나 처음부터 다시 해 주세요.'
      : arrival === 'cancelled' || arrival === 'failed'
        ? ARRIVAL_NOTES[arrival]
        : '';

  if (own === undefined) return loading;

  return (
    <VStack gap={6}>
      {note && <Banner status={arrival === 'cancelled' ? 'info' : 'warning'} title={note} />}
      <VStack gap={2}>
        <Heading level={1}>스튜디오 출석과 수강권, 한곳에서 관리해요</Heading>
        <Text color="secondary">수강생은 앱 설치 없이 QR로 출석해요.</Text>
      </VStack>
      <VStack gap={2}>
        {own ? (
          <Button
            label={`${own.name} 관리하기`}
            variant="primary"
            size="lg"
            onClick={() => navigate({ studio: own.code, mode: 'admin' })}
          />
        ) : (
          <>
            <Button label="내 스튜디오 개설하기" variant="primary" size="lg" onClick={() => onCreate()} />
            <Button label="운영자 로그인" size="lg" onClick={onLogin} />
          </>
        )}
        <Button
          label="데모 둘러보기"
          variant="ghost"
          size="lg"
          onClick={() => navigate({ studio: DEMO_STUDIO_CODE, mode: 'admin', tab: 'care' })}
        />
      </VStack>
      <List hasDividers>
        {FEATURES.map(([label, description]) => (
          <ListItem key={label} label={label} description={<Text type="supporting" color="secondary">{description}</Text>} />
        ))}
      </List>
      <VStack gap={2}>
        <HStack justify="center">
          <Button label="수강생이신가요? 스튜디오 찾기" variant="ghost" onClick={() => setFinding(true)} />
        </HStack>
        <LegalLinks />
      </VStack>
      {finding && <StudioFinder onClose={() => setFinding(false)} />}
    </VStack>
  );
}
