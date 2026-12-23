import { AppShell } from '@astryxdesign/core/AppShell';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { VStack } from '@astryxdesign/core/VStack';
import type { ReactNode } from 'react';
import logoLockup from '../assets/logo-lockup.svg';
import { navigate, type Mode } from '../lib/route';
import { BrandButton } from '../shared/BrandButton';

type Props = { studioName?: string; mode: Mode; isInstructor?: boolean; children: ReactNode };

export function StudentFrame({ studioName, mode, isInstructor, children }: Props) {
  return (
    <AppShell height="auto" mobileNav={false} variant="wash">
      <Layout
        height="auto"
        contentWidth={640}
        padding={4}
        header={
          <LayoutHeader hasDivider>
            <VStack gap={2}>
              {studioName ? (
                <HStack>
                  <BrandButton studioName={studioName} />
                </HStack>
              ) : (
                <HStack height="var(--size-element-md)">
                  <img src={logoLockup} alt="고요 스튜디오" height="100%" />
                </HStack>
              )}
              {studioName && (
                <TabList value={mode} onChange={(value) => navigate({ mode: value as Mode })} layout="fill">
                  <Tab value="qr" label="출석" />
                  <Tab value="trial" label="체험" />
                  <Tab value="register" label="등록" />
                  {isInstructor && <Tab value="admin" label="강사" />}
                </TabList>
              )}
            </VStack>
          </LayoutHeader>
        }
        content={<LayoutContent isScrollable={false}>{children}</LayoutContent>}
      />
    </AppShell>
  );
}
