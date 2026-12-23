import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { navigate, openStudioAbout } from '../lib/route';
import { recentStudios, storeGet, studioKey } from '../lib/storage';
import { useErrorToast } from '../lib/useErrorToast';

const DEMO_STUDIO_CODE = 'goyo-jeju';

type FoundStudio = { code: string; name: string; categories: string };

function pickStudio(code: string) {
  if (storeGet(studioKey('goyo_last_member', code))) navigate({ studio: code, mode: 'qr' });
  else openStudioAbout(code);
}

export function Home() {
  const toast = useToast();
  const showError = useErrorToast();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FoundStudio[] | null>(null);
  const [recents] = useState(recentStudios);
  const q = query.trim();
  const notReady = () => toast({ body: '준비 중인 화면이에요' });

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

  return (
    <VStack gap={6}>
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
        <Button label="스튜디오 만들기" variant="primary" size="lg" onClick={notReady} />
        <Button label="데모 둘러보기" size="lg" onClick={() => navigate({ studio: DEMO_STUDIO_CODE, mode: 'qr' })} />
        <Button label="강사 로그인" variant="ghost" size="lg" onClick={notReady} />
      </VStack>
    </VStack>
  );
}
