import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { useState, type ComponentProps } from 'react';
import { navigate, type AdminTab } from '../lib/route';
import { InstructorFrame } from './InstructorFrame';
import { InstructorScreens } from './InstructorScreens';
import { keep } from './kept';

type Props = Omit<ComponentProps<typeof InstructorScreens>, 'visit' | 'onTab'> & {
  onCreate: () => void;
};

export function InstructorApp({ studio, onCreate, ...screens }: Props) {
  const [visit, setVisit] = useState(0);
  const isNarrow = useMediaQuery('(max-width: 479px)');
  const create = <Button label="내 스튜디오 개설하기" onClick={onCreate} />;
  // 보고 있는 탭을 다시 누르면 주소가 그대로라, 새로 읽을 신호를 따로 둔다
  const openTab = (tab: AdminTab) => {
    navigate({ tab });
    setVisit((n) => n + 1);
  };
  const openMenu = (tab: AdminTab) => {
    // 도움말은 보던 화면의 설명부터 연다
    if (tab === 'help' && screens.tab !== 'help') keep('help:section', screens.tab);
    openTab(tab);
  };
  return (
    <InstructorFrame studioName={studio.name} tab={screens.tab} onTab={openMenu}>
      <VStack gap={4}>
        {studio.is_demo && (
          <Banner
            status="info"
            title="누구나 볼 수 있는 데모예요. 실제 개인정보는 입력하지 마세요."
            // endContent는 글 옆 자리를 먼저 차지해 좁은 폭에서 글이 여러 줄로 접힌다
            description={isNarrow ? <HStack>{create}</HStack> : undefined}
            endContent={isNarrow ? undefined : create}
          />
        )}
        <InstructorScreens key={studio.code} studio={studio} visit={visit} onTab={openTab} {...screens} />
      </VStack>
    </InstructorFrame>
  );
}
