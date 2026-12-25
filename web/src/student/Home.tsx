import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { navigate, openLoginToLink, openStudioAbout } from '../lib/route';
import {
  clearSocialResult,
  dropPendingSocial,
  peekSocialResult,
  PROVIDER_NAMES,
  type PendingSocial,
} from '../lib/social';
import { recentStudios, storeGet, studioKey } from '../lib/storage';
import { baseUrl } from '../lib/templates';
import { useErrorToast } from '../lib/useErrorToast';
import { LegalLinks } from '../shared/LegalLinks';
import { loading } from '../shared/LoadBoundary';

const DEMO_STUDIO_CODE = 'goyo-jeju';

const OPEN_REQUEST =
  "안녕하세요, 선생님. 수강생이 앱 설치 없이 QR로 출석하고 남은 횟수도 바로 확인할 수 있는 '고요'라는 서비스가 있어서 알려 드려요. 우리 스튜디오도 개설해 주시면 좋겠어요.";

type FoundStudio = { code: string; name: string; categories: string };

function pickStudio(code: string) {
  if (storeGet(studioKey('goyo_last_member', code))) navigate({ studio: code, mode: 'qr' });
  else openStudioAbout(code);
}

const ARRIVAL_NOTES = {
  cancelled: '소셜 로그인을 취소했어요.',
  failed: '소셜 로그인을 하지 못했어요. 잠시 뒤 다시 해 주세요.',
};

type Props = { onCreate: (social?: PendingSocial) => void; onLogin: () => void };

export function Home({ onCreate, onLogin }: Props) {
  const toast = useToast();
  const showError = useErrorToast();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState<{ q: string; studios: FoundStudio[] } | null>(null);
  const [recents] = useState(recentStudios);
  const [askOpen, setAskOpen] = useState(false);
  const q = query.trim();
  const [arrival, setArrival] = useState(peekSocialResult);
  // undefined는 확인 중, null은 만료
  const [pending, setPending] = useState<PendingSocial | null>();

  useEffect(clearSocialResult, []);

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

  useEffect(() => {
    if (q.length < 2) {
      setSearched(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ studios: FoundStudio[] }>(`/api/studios/search?q=${encodeURIComponent(q)}`);
        if (!stale) setSearched({ q, studios: data.studios });
      } catch (e) {
        if (!stale) showError((e as Error).message);
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q, showError]);

  const copyRequest = async () => {
    try {
      await navigator.clipboard.writeText(`${OPEN_REQUEST}\n${baseUrl}`);
      toast({ body: '메시지를 복사했어요.' });
    } catch {
      showError('복사 권한을 확인해 주세요.');
    }
  };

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

  return (
    <VStack gap={6}>
      {note && <Banner status={arrival === 'cancelled' ? 'info' : 'warning'} title={note} />}
      <VStack gap={2}>
        <Heading level={1}>다니는 스튜디오를 찾아주세요</Heading>
        <TextInput
          label="스튜디오 이름 검색 (2글자 이상)"
          isLabelHidden
          placeholder="스튜디오 이름 검색 (2글자 이상)"
          size="lg"
          value={query}
          onChange={setQuery}
        />
        {searched && searched.q === q && searched.studios.length === 0 && (
          <HStack gap={2} wrap="wrap" align="center">
            <Text color="secondary">아직 찾으시는 스튜디오가 없나요?</Text>
            <Button label="운영자에게 개설 요청하기" onClick={() => setAskOpen(true)} />
          </HStack>
        )}
        {searched && searched.studios.length > 0 && (
          <List hasDividers>
            {searched.studios.map((st) => (
              <ListItem
                key={st.code}
                label={st.name}
                description={`${st.code} · ${st.categories}`}
                onClick={() => pickStudio(st.code)}
              />
            ))}
          </List>
        )}
      </VStack>
      {recents.length > 0 && (
        <List hasDividers header="최근 방문">
          {recents.map((r) => (
            <ListItem key={r.code} label={r.name} description={r.code} onClick={() => pickStudio(r.code)} />
          ))}
        </List>
      )}
      <VStack gap={2}>
        <Text color="secondary">스튜디오를 운영하고 계신가요?</Text>
        <HStack gap={2} wrap="wrap">
          <Button label="내 스튜디오 개설하기" variant="primary" size="lg" onClick={() => onCreate()} />
          <Button label="데모 둘러보기" size="lg" onClick={() => navigate({ studio: DEMO_STUDIO_CODE, mode: 'qr' })} />
        </HStack>
        <HStack justify="center">
          <Button label="운영자 로그인" variant="ghost" size="lg" onClick={onLogin} />
        </HStack>
      </VStack>
      <LegalLinks />
      {askOpen && (
        <Dialog isOpen onOpenChange={(open) => !open && setAskOpen(false)} width={520}>
          <Layout
            padding={4}
            header={<DialogHeader title="운영자에게 개설 요청하기" onOpenChange={() => setAskOpen(false)} />}
            content={
              <LayoutContent>
                <VStack gap={3}>
                  <Card padding={3}>
                    <VStack gap={1}>
                      <Text type="supporting" color="primary">
                        {OPEN_REQUEST}
                      </Text>
                      <Text type="supporting" color="primary" wordBreak="break-all">
                        {baseUrl}
                      </Text>
                    </VStack>
                  </Card>
                  <Button label="메시지 복사" variant="primary" size="lg" onClick={copyRequest} />
                  <Text type="supporting" color="secondary">
                    복사한 메시지를 카카오톡이나 인스타그램 DM으로 다니는 스튜디오에 보내 주세요.
                  </Text>
                </VStack>
              </LayoutContent>
            }
          />
        </Dialog>
      )}
    </VStack>
  );
}
