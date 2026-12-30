import { Card } from '@astryxdesign/core/Card';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
import { VStack } from '@astryxdesign/core/VStack';
import type { ReactNode } from 'react';
import { useReveal } from './useReveal';

// count가 있는 구역은 0건이면 숨긴다. 보던 구역은 마지막 카드를 처리해도 남겨, 화면이 다른 구역으로 튀지 않게 한다
export type Section<K extends string> = { key: K; label: string; count?: number; content: ReactNode };

type Props<K extends string> = { label: string; sections: Section<K>[]; value: K; onChange: (key: K) => void };

export function Sections<K extends string>({ label, sections, value, onChange }: Props<K>) {
  const shown = sections.filter((s) => s.count !== 0 || s.key === value);
  const current = shown.find((s) => s.key === value) ?? sections[0];
  return (
    <VStack gap={4}>
      <TabList aria-label={label} value={current.key} onChange={(key) => onChange(key as K)} hasDivider>
        {shown.map((s) => (
          <Tab key={s.key} value={s.key} label={s.count === undefined ? s.label : `${s.label} ${s.count}`} />
        ))}
      </TabList>
      {current.count !== undefined && <VisuallyHidden as="h2">{current.label}</VisuallyHidden>}
      <Cards key={current.key}>
        {current.count === 0 ? (
          <Card>
            <Text color="secondary" display="block" justify="center">
              모두 확인했어요.
            </Text>
          </Card>
        ) : (
          current.content
        )}
      </Cards>
    </VStack>
  );
}

function Cards({ children }: { children: ReactNode }) {
  const ref = useReveal<HTMLDivElement>();
  return (
    <VStack ref={ref} gap={3}>
      {children}
    </VStack>
  );
}
