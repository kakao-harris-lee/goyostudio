import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { addressLine } from '../lib/format';
import type { StudioAddress } from '../lib/types';
import { useErrorToast } from '../lib/useErrorToast';

// 좌표가 없어 지도 앱의 주소 검색 결과로 연다
const MAPS = [
  ['카카오맵에서 보기', 'https://map.kakao.com/link/search/'],
  ['네이버 지도에서 보기', 'https://map.naver.com/p/search/'],
];

export function Directions({ address }: { address: StudioAddress }) {
  const toast = useToast();
  const showError = useErrorToast();
  const line = addressLine(address);
  const query = encodeURIComponent(address.road || address.jibun);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      toast({ body: '주소를 복사했어요.' });
    } catch {
      showError('복사 권한을 확인해 주세요.');
    }
  };
  return (
    <VStack gap={2}>
      <VStack gap={1}>
        <Text>{line}</Text>
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {`우편번호 ${address.zonecode}`}
        </Text>
      </VStack>
      <HStack gap={2} wrap="wrap">
        <Button label="주소 복사" onClick={copy} />
        {MAPS.map(([label, url]) => (
          <Button key={label} label={label} href={url + query} target="_blank" rel="noopener noreferrer" />
        ))}
      </HStack>
    </VStack>
  );
}
