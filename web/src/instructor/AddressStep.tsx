import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { FieldStatus } from '@astryxdesign/core/FieldStatus';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useRef, useState } from 'react';
import { embedPostcode } from '../lib/postcode';
import type { StudioAddress } from '../lib/types';

const DETAIL_MAX = 60;

type Props = {
  value: StudioAddress | null;
  onChange: (value: StudioAddress | null) => void;
  onEnter: () => void;
};

export function AddressStep({ value, onChange, onEnter }: Props) {
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState('');
  const frame = useRef<HTMLDivElement>(null);
  const pick = useRef(onChange);
  pick.current = onChange;

  useEffect(() => {
    if (!searching) return;
    let closed = false;
    embedPostcode(
      frame.current!,
      () => closed,
      (address) => {
        pick.current(address);
        setSearching(false);
      },
    ).catch((e: Error) => {
      if (closed) return;
      setFailure(e.message);
      setSearching(false);
    });
    return () => {
      closed = true;
    };
  }, [searching]);

  const search = () => {
    setFailure('');
    setSearching(true);
  };

  if (searching) {
    return (
      <VStack gap={2}>
        <Button label="검색 닫기" onClick={() => setSearching(false)} />
        <div ref={frame} className="postcode-frame" />
      </VStack>
    );
  }
  return (
    <VStack gap={2}>
      {value && (
        <>
          <Card variant="muted" padding={3}>
            <VStack gap={1}>
              <Text weight="semibold">{value.road || value.jibun}</Text>
              <Text type="supporting" color="secondary" hasTabularNumbers>
                {[`우편번호 ${value.zonecode}`, value.building].filter(Boolean).join(' · ')}
              </Text>
            </VStack>
          </Card>
          <TextInput
            label="상세 주소"
            placeholder="예: 2층 201호"
            size="lg"
            value={value.detail}
            enterKeyHint="next"
            hasAutoFocus
            onEnter={onEnter}
            onChange={(detail) => onChange({ ...value, detail: detail.slice(0, DETAIL_MAX) })}
          />
        </>
      )}
      <HStack gap={2} wrap="wrap">
        <Button
          label={value ? '주소 다시 검색' : '주소 검색'}
          variant={value ? 'secondary' : 'primary'}
          size="lg"
          onClick={search}
        />
        {value && <Button label="주소 지우기" variant="ghost" size="lg" onClick={() => onChange(null)} />}
      </HStack>
      {failure && <FieldStatus type="error" message={failure} variant="detached" />}
    </VStack>
  );
}
