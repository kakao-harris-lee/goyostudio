import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import { LAST_STUDIO_KEY, storeSet } from '../lib/storage';
import { StudentFrame } from '../student/StudentFrame';
import { PRIVACY, TERMS } from './documents';

const PAGES = {
  '/terms': { doc: TERMS, other: ['/privacy', PRIVACY.title] },
  '/privacy': { doc: PRIVACY, other: ['/terms', TERMS.title] },
};

export type LegalPath = keyof typeof PAGES;

export function LegalPage({ path }: { path: LegalPath }) {
  const { doc, other } = PAGES[path];
  return (
    <StudentFrame mode="qr">
      <VStack gap={6}>
        <VStack gap={3}>
          <Heading level={1}>{doc.title}</Heading>
          <Banner status="warning" title={doc.notice} />
        </VStack>
        {doc.sections.map((section) => (
          <VStack key={section.heading} gap={2}>
            <Heading level={2}>{section.heading}</Heading>
            {section.blocks.map((block, i) =>
              typeof block === 'string' ? (
                <Text key={i}>{block}</Text>
              ) : (
                <List key={i} listStyle="disc" density="compact">
                  {block.map((item) => (
                    <ListItem key={item} label={<Text>{item}</Text>} />
                  ))}
                </List>
              ),
            )}
          </VStack>
        ))}
        <VStack gap={2} align="center">
          <Link href={other[0]}>{other[1]}</Link>
          <Button
            label="처음으로"
            variant="ghost"
            onClick={() => {
              // 마지막 스튜디오가 남아 있으면 홈이 아니라 그 스튜디오가 열린다
              storeSet(LAST_STUDIO_KEY, null);
              location.assign('/');
            }}
          />
        </VStack>
      </VStack>
    </StudentFrame>
  );
}
