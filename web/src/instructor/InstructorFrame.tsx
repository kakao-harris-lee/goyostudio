import { AppShell } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter, LayoutHeader } from '@astryxdesign/core/Layout';
import { SideNav, SideNavItem } from '@astryxdesign/core/SideNav';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import type { ReactNode } from 'react';
import type { AdminTab } from '../lib/route';
import { BrandButton } from '../shared/BrandButton';
import { insecureBanner } from '../shared/InsecureBanner';

const BOTTOM_TABS: [AdminTab, string][] = [
  ['care', '할 일'],
  ['schedule', '시간표'],
  ['members', '회원'],
  ['message', '메시지'],
  ['history', '기록'],
];
const HEADER_TABS: [AdminTab, string][] = [
  ['settings', '설정'],
  ['help', '도움말'],
];
const SIDE_TABS = [...BOTTOM_TABS, ...HEADER_TABS];

type Props = { studioName: string; tab: AdminTab; onTab: (tab: AdminTab) => void; children: ReactNode };

export function InstructorFrame({ studioName, tab, onTab, children }: Props) {
  const isWide = useMediaQuery('(min-width: 768px)');

  // 폭이 바뀌어도 children이 다시 마운트되지 않도록 두 폭의 요소 구조를 같게 두고 슬롯만 바꾼다
  return (
    <AppShell
      mobileNav={false}
      variant="wash"
      banner={insecureBanner}
      sideNav={
        isWide ? (
          <SideNav header={<BrandButton studioName={studioName} />}>
            {SIDE_TABS.map(([value, label]) => (
              <SideNavItem
                key={value}
                label={label}
                size="lg"
                isSelected={tab === value}
                onClick={() => onTab(value)}
              />
            ))}
          </SideNav>
        ) : undefined
      }
    >
      <Layout
        padding={4}
        contentWidth={912}
        header={
          isWide ? undefined : (
            <LayoutHeader hasDivider>
              <HStack justify="between" align="center">
                <BrandButton studioName={studioName} />
                {/* 긴 스튜디오 이름이 이 버튼들을 눌러 글자가 잘리지 않게 한다 */}
                <HStack style={{ flexShrink: 0 }}>
                  {HEADER_TABS.map(([value, label]) => (
                    <Button
                      key={value}
                      label={label}
                      variant={tab === value ? 'secondary' : 'ghost'}
                      onClick={() => onTab(value)}
                    />
                  ))}
                </HStack>
              </HStack>
            </LayoutHeader>
          )
        }
        content={<LayoutContent>{children}</LayoutContent>}
        footer={
          isWide ? undefined : (
            <LayoutFooter hasDivider padding={1}>
              <TabList value={tab} onChange={(value) => onTab(value as AdminTab)} layout="fill" size="lg">
                {BOTTOM_TABS.map(([value, label]) => (
                  <Tab key={value} value={value} label={label} />
                ))}
              </TabList>
            </LayoutFooter>
          )
        }
      />
    </AppShell>
  );
}
