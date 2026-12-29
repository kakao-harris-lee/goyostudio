import { HStack } from '@astryxdesign/core/HStack';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { ReactNode } from 'react';

type Props = { label: string; lines: (string | false | null | undefined)[]; children: ReactNode };

// 금액, 기한, 회원과 다른 입금자명, 주의 메모는 여기에 넣지 않고 카드에 바로 보인다(docs/05 3장)
export function DetailTip({ label, lines, children }: Props) {
  const shown = lines.filter((line) => !!line) as string[];
  if (!shown.length) return children;
  return (
    <HStack gap={1} align="center">
      {children}
      <InfoTip
        label={`${label} 자세히`}
        content={
          <VStack gap={1}>
            {shown.map((line) => (
              <Text key={line} type="supporting" color="inherit">
                {line}
              </Text>
            ))}
          </VStack>
        }
      />
    </HStack>
  );
}
