import { AppShell } from '@astryxdesign/core/AppShell';
import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { VStack } from '@astryxdesign/core/VStack';
import type { ReactNode } from 'react';
import { navigate, type Mode } from '../lib/route';
import { Wordmark } from '../shared/BrandButton';
import { insecureBanner } from '../shared/InsecureBanner';
import { Logo } from '../shared/Logo';

type Props = {
  hasStudio?: boolean;
  studioName?: string;
  mode: Mode;
  isInstructor?: boolean;
  children: ReactNode;
};

export function StudentFrame({ hasStudio, studioName, mode, isInstructor, children }: Props) {
  return (
    <AppShell height="auto" mobileNav={false} variant="wash" banner={insecureBanner}>
      <Layout
        height="auto"
        contentWidth={640}
        padding={4}
        header={
          <LayoutHeader hasDivider>
            <VStack gap={2}>
              {hasStudio && studioName ? (
                <HStack>
                  <Button variant="ghost" icon={<Logo />} label={studioName} onClick={() => navigate({ mode: 'qr' })} />
                </HStack>
              ) : (
                <HStack align="center" height="var(--size-element-md)">
                  <Wordmark />
                </HStack>
              )}
              {studioName && (
                <TabList value={mode} onChange={(value) => navigate({ mode: value as Mode })} layout="fill">
                  <Tab value="qr" label="출석" />
                  <Tab value="trial" label="체험" />
                  <Tab value="register" label="등록" />
                  {isInstructor && <Tab value="admin" label="운영자" />}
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
