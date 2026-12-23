import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/VStack';
import type { ComponentProps } from 'react';
import type { AdminTab } from '../lib/route';
import type { Studio } from '../lib/types';
import { loading } from '../shared/LoadBoundary';
import { InstructorFrame } from './InstructorFrame';
import { InstructorScreens } from './InstructorScreens';

type Props = Omit<ComponentProps<typeof InstructorScreens>, 'studio'> & {
  studio?: Studio;
  tab: AdminTab;
  onCreate: () => void;
};

export function InstructorApp({ studio, onCreate, ...screens }: Props) {
  return (
    <InstructorFrame studioName={studio?.name} tab={screens.tab}>
      {studio ? (
        <VStack gap={4}>
          {studio.is_demo && (
            <Banner
              status="info"
              title="누구나 볼 수 있는 데모입니다. 실제 개인정보를 입력하지 마세요."
              endContent={<Button label="내 스튜디오 만들기" onClick={onCreate} />}
            />
          )}
          <InstructorScreens key={studio.code} studio={studio} {...screens} />
        </VStack>
      ) : (
        loading
      )}
    </InstructorFrame>
  );
}
