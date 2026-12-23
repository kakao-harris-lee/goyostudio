import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { VStack } from '@astryxdesign/core/VStack';
import { useState, type ComponentProps } from 'react';
import { navigate, type AdminTab } from '../lib/route';
import { InstructorFrame } from './InstructorFrame';
import { InstructorScreens } from './InstructorScreens';

type Props = Omit<ComponentProps<typeof InstructorScreens>, 'visit' | 'onTab'> & {
  onCreate: () => void;
};

export function InstructorApp({ studio, onCreate, ...screens }: Props) {
  const [visit, setVisit] = useState(0);
  // 보고 있는 탭을 다시 누르면 주소가 그대로라, 새로 읽을 신호를 따로 둔다
  const openTab = (tab: AdminTab) => {
    navigate({ tab });
    setVisit((n) => n + 1);
  };
  return (
    <InstructorFrame studioName={studio.name} tab={screens.tab} onTab={openTab}>
      <VStack gap={4}>
        {studio.is_demo && (
          <Banner
            status="info"
            title="누구나 볼 수 있는 데모입니다. 실제 개인정보를 입력하지 마세요."
            endContent={<Button label="내 스튜디오 만들기" onClick={onCreate} />}
          />
        )}
        <InstructorScreens key={studio.code} studio={studio} visit={visit} onTab={openTab} {...screens} />
      </VStack>
    </InstructorFrame>
  );
}
