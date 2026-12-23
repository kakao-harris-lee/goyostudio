import { AppShell } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutFooter, LayoutHeader } from '@astryxdesign/core/Layout';
import { SideNav, SideNavItem } from '@astryxdesign/core/SideNav';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import type { ReactNode } from 'react';
import { navigate, type AdminTab } from '../lib/route';
import { BrandButton } from '../shared/BrandButton';

const BOTTOM_TABS: [AdminTab, string][] = [
  ['care', '할 일'],
  ['schedule', '시간표'],
  ['members', '회원'],
  ['message', '메시지'],
  ['history', '기록'],
];
const SIDE_TABS: [AdminTab, string][] = [...BOTTOM_TABS, ['settings', '설정']];

type Props = { studioName?: string; tab: AdminTab; children: ReactNode };

export function InstructorFrame({ studioName, tab, children }: Props) {
  const isWide = useMediaQuery('(min-width: 768px)');

  // 폭이 바뀌어도 children이 다시 마운트되지 않도록 두 폭의 요소 구조를 같게 두고 슬롯만 바꾼다
  return (
    <AppShell
      mobileNav={false}
      variant="wash"
      sideNav={
        isWide ? (
          <SideNav header={<BrandButton studioName={studioName} />}>
            {SIDE_TABS.map(([value, label]) => (
              <SideNavItem
                key={value}
                label={label}
                size="lg"
                isSelected={tab === value}
                onClick={() => navigate({ tab: value })}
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
                <Button
                  label="설정"
                  variant={tab === 'settings' ? 'secondary' : 'ghost'}
                  onClick={() => navigate({ tab: 'settings' })}
                />
              </HStack>
            </LayoutHeader>
          )
        }
        content={<LayoutContent>{children}</LayoutContent>}
        footer={
          isWide ? undefined : (
            <LayoutFooter hasDivider padding={1}>
              <TabList value={tab} onChange={(value) => navigate({ tab: value as AdminTab })} layout="fill" size="lg">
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
