import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { navigate, openStudioAbout } from '../lib/route';
import { recentStudios, storeGet, studioKey } from '../lib/storage';
import { baseUrl } from '../lib/templates';
import { useErrorToast } from '../lib/useErrorToast';

const OPEN_REQUEST =
  "안녕하세요, 선생님. 수강생이 앱 설치 없이 QR로 출석하고 남은 횟수도 바로 확인할 수 있는 '고요'라는 서비스가 있어서 알려 드려요. 우리 스튜디오도 개설해 주시면 좋겠어요.";

type FoundStudio = { code: string; name: string; categories: string };

function pickStudio(code: string) {
  if (storeGet(studioKey('goyo_last_member', code))) navigate({ studio: code, mode: 'qr' });
  else openStudioAbout(code);
}

export function StudioFinder({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const showError = useErrorToast();
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState<{ q: string; studios: FoundStudio[] } | null>(null);
  const [recents] = useState(recentStudios);
  const [asking, setAsking] = useState(false);
  const q = query.trim();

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

  const request = (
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
      <Button label="다시 찾기" variant="ghost" size="lg" onClick={() => setAsking(false)} />
    </VStack>
  );

  const search = (
    <VStack gap={4}>
      <Text type="supporting" color="secondary">
        출석은 스튜디오에 있는 QR을 찍으면 바로 할 수 있어요.
      </Text>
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
          <Button label="운영자에게 개설 요청하기" onClick={() => setAsking(true)} />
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
      {recents.length > 0 && (
        <List hasDividers header="최근 방문">
          {recents.map((r) => (
            <ListItem key={r.code} label={r.name} description={r.code} onClick={() => pickStudio(r.code)} />
          ))}
        </List>
      )}
    </VStack>
  );

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520}>
      <Layout
        padding={4}
        header={
          <DialogHeader title={asking ? '운영자에게 개설 요청하기' : '다니는 스튜디오 찾기'} onOpenChange={onClose} />
        }
        content={<LayoutContent>{asking ? request : search}</LayoutContent>}
      />
    </Dialog>
  );
}
