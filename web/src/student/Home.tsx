import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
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
import { useErrorToast } from '../lib/useErrorToast';
import { LegalLinks } from '../shared/LegalLinks';
import { loading } from '../shared/LoadBoundary';

const DEMO_STUDIO_CODE = 'goyo-jeju';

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
  const showError = useErrorToast();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoundStudio[] | null>(null);
  const [recents] = useState(recentStudios);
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
      setResults(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api<{ studios: FoundStudio[] }>(`/api/studios/search?q=${encodeURIComponent(q)}`);
        if (!stale) setResults(data.studios);
      } catch (e) {
        if (!stale) showError((e as Error).message);
      }
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [q, showError]);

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
        <Heading level={1}>스튜디오를 찾아 주세요</Heading>
        <Text color="secondary">다니는 스튜디오 이름을 2글자 이상 입력해 보세요.</Text>
        <TextInput
          label="스튜디오 이름"
          isLabelHidden
          placeholder="스튜디오 이름"
          size="lg"
          value={query}
          onChange={setQuery}
        />
        {results && results.length === 0 && <Text color="secondary">검색 결과가 없어요.</Text>}
        {results && results.length > 0 && (
          <List hasDividers>
            {results.map((st) => (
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
        <Button label="스튜디오 만들기" variant="primary" size="lg" onClick={() => onCreate()} />
        <Button label="데모 둘러보기" size="lg" onClick={() => navigate({ studio: DEMO_STUDIO_CODE, mode: 'qr' })} />
        <Button label="강사 로그인" variant="ghost" size="lg" onClick={onLogin} />
      </VStack>
      <LegalLinks />
    </VStack>
  );
}
