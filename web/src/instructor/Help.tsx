import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useRef, useState, type ReactNode } from 'react';
import type { AdminTab } from '../lib/route';
import { FLOW, TOPICS } from './helpContent';
import { useKept } from './kept';
import { Sections } from './Sections';

const WHO_COLORS = { 운영자: 'green', 수강생: 'blue', 자동: 'gray' } as const;

export function Help({ onTab }: { onTab: (tab: AdminTab) => void }) {
  const [section, setSection] = useKept('help:section', 'flow');
  return (
    <VStack gap={4}>
      <Heading level={1}>도움말</Heading>
      <Sections
        label="도움말 구역"
        value={section}
        onChange={setSection}
        sections={[
          { key: 'flow', label: '전체 흐름', content: <Flow onTab={onTab} /> },
          ...TOPICS.map((topic) => ({
            key: topic.tab as string,
            label: topic.label,
            content: (
              <>
                <Card>
                  <VStack gap={2}>
                    <Heading level={2}>버튼 설명</Heading>
                    <VStack gap={0}>
                      {topic.groups.map((group, i) => (
                        <Fold key={group.title} title={group.title} isFirst={i === 0} defaultIsOpen={i === 0}>
                          {group.buttons.map(([name, text]) => (
                            <VStack key={name} gap={0}>
                              <Text weight="semibold">{name}</Text>
                              <Text color="secondary">{text}</Text>
                            </VStack>
                          ))}
                        </Fold>
                      ))}
                    </VStack>
                  </VStack>
                </Card>
                <Card>
                  <VStack gap={2}>
                    <Heading level={2}>자주 묻는 질문</Heading>
                    <VStack gap={0}>
                      {topic.questions.map(([question, answer], i) => (
                        <Fold key={question} title={question} isFirst={i === 0}>
                          <Text color="secondary">{answer}</Text>
                        </Fold>
                      ))}
                    </VStack>
                  </VStack>
                </Card>
              </>
            ),
          })),
        ]}
      />
      <HStack justify="center">
        <Link href="/support" target="_blank" type="supporting" color="secondary" hasUnderline>
          찾는 내용이 없으면 문의해 주세요
        </Link>
      </HStack>
    </VStack>
  );
}

function Flow({ onTab }: { onTab: (tab: AdminTab) => void }) {
  return FLOW.map(({ title, open: [label, tab], lines }, i) => (
    <Card key={title}>
      <VStack gap={3}>
        <HStack gap={2} justify="between" align="center">
          <Heading level={2}>{`${i + 1}. ${title}`}</Heading>
          <Button label={`${title} ${label}`} style={{ flexShrink: 0 }} onClick={() => onTab(tab)}>
            {label}
          </Button>
        </HStack>
        {lines.map(([who, text]) => (
          <HStack key={text} gap={2} align="start">
            {/* 이름표 글자 수가 달라도 설명이 같은 자리에서 시작한다 */}
            <HStack width="calc(var(--spacing-12) + var(--spacing-1))" style={{ flexShrink: 0 }}>
              <Token label={who} color={WHO_COLORS[who]} size="sm" />
            </HStack>
            <StackItem size="fill">
              <Text>{text}</Text>
            </StackItem>
          </HStack>
        ))}
      </VStack>
    </Card>
  ));
}

type FoldProps = { title: string; isFirst: boolean; defaultIsOpen?: boolean; children: ReactNode };

// Collapsible은 공용 motion 코드를 첫 묶음으로 끌어올려 출석 화면이 받는 JS가 늘어난다
function Fold({ title, isFirst, defaultIsOpen = false, children }: FoldProps) {
  const [isOpen, setIsOpen] = useState(defaultIsOpen);
  const toggleRef = useRef<HTMLButtonElement>(null);
  return (
    <VStack gap={0}>
      {!isFirst && <Divider />}
      <List>
        <ListItem
          label={<Text weight="bold">{title}</Text>}
          endContent={
            <IconButton
              ref={toggleRef}
              label={title}
              variant="ghost"
              icon={<Icon icon={isOpen ? 'chevronDown' : 'chevronRight'} />}
              aria-expanded={isOpen}
              onClick={() => setIsOpen(!isOpen)}
            />
          }
          interactiveRef={toggleRef}
        />
      </List>
      {isOpen && (
        <VStack gap={3} padding={2}>
          {children}
        </VStack>
      )}
    </VStack>
  );
}
