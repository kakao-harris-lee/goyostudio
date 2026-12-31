import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxListItem } from '@astryxdesign/core/CheckboxList';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { List } from '@astryxdesign/core/List';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ToggleButton } from '@astryxdesign/core/ToggleButton';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { dateText, fmtPhone } from '../lib/format';
import { fillTpl } from '../lib/templates';
import type { ClosureNotice, Dashboard } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { DetailTip } from './DetailTip';
import { keep, readKept, useKept } from './kept';
import { MessageBox } from './MessageBox';
import { Sections } from './Sections';
import { TemplateManager, ToneToggle, useTemplateDrafts, VarChips } from './TemplateManager';
import { isActiveTrial, trialVars } from './TrialCard';
import { useShare } from './useShare';

const FILTERS = [
  ['ALL', '전체'],
  ['EXPIRING', '만료 임박'],
  ['OVERDUE', '만료 후'],
  ['TRIAL', '체험 신청자'],
] as const;

const LIST_HEIGHT = 'calc(var(--spacing-12) * 6)';

type Filter = (typeof FILTERS)[number][0];

type Row = {
  key: string;
  kind: string;
  name: string;
  phone: string;
  sub: string;
  memberId?: number;
  vars: Record<string, string>;
};

const messageRows = (dashboard: Dashboard): Row[] => [
  ...dashboard.members.map((m) => ({
    key: `m_${m.id}`,
    kind: m.status.state,
    name: m.name,
    phone: m.phone,
    sub: `${m.status.label} · 잔여 ${m.status.remain_text} · 만료 ${dateText(m.status.end_date || '-')}`,
    memberId: m.id,
    vars: { name: m.name, remain: m.status.remain_text, end_date: m.status.end_date, status_label: m.status.label },
  })),
  ...dashboard.trial_bookings.filter(isActiveTrial).map((t) => ({
    key: `t_${t.id}`,
    kind: 'TRIAL',
    name: t.name,
    phone: t.phone,
    sub: `체험 ${dateText(t.target_date)} ${t.start_time}`,
    vars: trialVars(t),
  })),
];

export function Messages({ dashboard, reload }: { dashboard: Dashboard; reload: () => Promise<void> }) {
  const [tone, setTone] = useKept('message:tone', 'soft');
  const [templateId, setTemplateId] = useKept<number | null>('message:template', null);
  const [body, setBody] = useKept('message:body', '');
  const [filter, setFilter] = useKept<Filter>('message:filter', 'ALL');
  const [query, setQuery] = useKept('message:query', '');
  const [selected, setSelected] = useKept<string[]>('message:selected', []);
  const [section, setSection] = useKept('message:section', 'send');
  // "보냄"은 다른 탭에 다녀오면 지워져야 해서 kept에 두지 않는다
  const [sent, setSent] = useState<string[]>([]);
  const drafts = useTemplateDrafts();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const isWide = useMediaQuery('(min-width: 768px)');
  const columns = isWide ? 2 : 1;
  const [top, setTop] = useState(0);
  // 위쪽 안내 띠의 높이가 스튜디오와 폭마다 달라, 두 카드가 시작하는 자리를 재서 남은 화면을 채운다
  const measureTop = useCallback((grid: HTMLDivElement | null) => {
    if (!grid) return;
    const observer = new ResizeObserver(() => setTop(grid.offsetTop));
    setTop(grid.offsetTop);
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);

  // 휴무 안내로 넘어온 첫 화면에서는 아래의 말투 맞춤이 방금 채운 문구를 덮지 않게 한다
  const arrived = useRef(false);
  useLayoutEffect(() => {
    const to = readKept<number | ClosureNotice>('message:to');
    if (to === undefined) return;
    keep('message:to', undefined);
    setSection('send');
    if (typeof to === 'number') {
      setSelected([`m_${to}`]);
    } else {
      setSelected(to.ids.map((id) => `m_${id}`));
      const found = dashboard.templates.filter((t) => t.code === to.code);
      const template = found.find((t) => t.tone === tone) ?? found[0];
      if (template) {
        arrived.current = true;
        setTemplateId(template.id);
        // 받는 사람 변수에는 휴무일이 없어 여기서 채운다
        setBody(template.body.replaceAll('{target_date}', dateText(to.date)));
      }
    }
    setFilter('ALL');
    setQuery('');
  }, []);

  const picked = dashboard.templates.find((t) => t.id === templateId);
  const pair = picked && dashboard.templates.find((t) => t.code === picked.code && t.tone === tone);
  // 할 일 탭에서 바꾼 말투도 여기에 맞춘다. 직접 고친 내용은 지우지 않는다
  useLayoutEffect(() => {
    if (arrived.current) {
      arrived.current = false;
      return;
    }
    if (!pair || pair === picked || body !== picked.body) return;
    setTemplateId(pair.id);
    setBody(pair.body);
  }, [tone]);

  const rows = messageRows(dashboard);
  const q = query.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (filter === 'ALL' || r.kind === filter) &&
      (!q || r.name.toLowerCase().includes(q) || r.phone.replace(/\D/g, '').slice(-4).includes(q)),
  );
  const chosen = rows.filter((r) => selected.includes(r.key));
  const select = (keys: string[], on: boolean) =>
    setSelected(on ? [...new Set([...selected, ...keys])] : selected.filter((k) => !keys.includes(k)));
  const write = (next: string) => {
    setBody(next);
    setSent([]);
  };

  return (
    <VStack gap={4}>
      <Heading level={1}>메시지</Heading>
      <Sections
        label="메시지 구역"
        value={section}
        onChange={setSection}
        sections={[
          {
            key: 'send',
            label: '보내기',
            content: (
              <>
                <Grid
                  ref={measureTop}
                  columns={columns}
                  gap={3}
                  // 빼는 간격은 비어 있는 ③ 카드와 그 위아래 여백이다
                  minHeight={isWide ? `calc(100dvh - ${top}px - var(--spacing-12) * 2 - var(--spacing-4))` : undefined}
                  data-reveal
                >
                  <Card>
                    <VStack gap={2} height="100%">
                      <Heading level={4} accessibilityLevel={2} weight="bold">
                        ① 문구 고르기
                      </Heading>
                      <ToneToggle tone={tone} onTone={setTone} />
                      <HStack gap={2} wrap="wrap">
                        {dashboard.templates
                          .filter((t) => t.tone === tone && t.code !== 'RENEWAL_REJECT')
                          .map((t) => (
                            <ToggleButton
                              key={t.id}
                              label={t.title}
                              isPressed={templateId === t.id}
                              onPressedChange={() => {
                                setTemplateId(t.id);
                                write(t.body);
                              }}
                            />
                          ))}
                      </HStack>
                      <DetailTip label="보낼 내용" lines={['여기서 고친 내용은 이번 발송에만 적용돼요.']}>
                        <Text type="supporting" color="secondary">
                          보낼 내용
                        </Text>
                      </DetailTip>
                      {picked && picked.tone !== tone && body.trim() && (
                        <Text type="supporting" color="secondary">
                          {`쓰던 내용은 그대로 뒀어요.${pair ? ' 문구를 다시 고르면 바꾼 말투로 채워져요.' : ''}`}
                        </Text>
                      )}
                      <VarChips textarea={textarea} onInsert={write} />
                      <TextArea
                        ref={textarea}
                        label="보낼 내용"
                        isLabelHidden
                        rows={5}
                        value={body}
                        onChange={write}
                        containerStyle={{ display: 'grid', flexGrow: 1 }}
                        controlStyle={{ display: 'grid', alignItems: 'stretch', flexGrow: 1 }}
                      />
                    </VStack>
                  </Card>
                  <Card>
                    <VStack gap={2} height="100%">
                      <Heading level={4} accessibilityLevel={2} weight="bold">
                        ② 받는 사람 고르기
                      </Heading>
                      <TextInput
                        label="받는 사람 검색"
                        isLabelHidden
                        size="lg"
                        placeholder="이름 또는 번호 뒤 4자리 검색"
                        value={query}
                        onChange={setQuery}
                      />
                      <HStack gap={2} wrap="wrap">
                        {FILTERS.map(([value, label]) => (
                          <ToggleButton
                            key={value}
                            label={label}
                            isPressed={filter === value}
                            onPressedChange={() => setFilter(value)}
                          />
                        ))}
                      </HStack>
                      <HStack gap={2} justify="between" align="center" wrap="wrap">
                        <Text type="supporting" color="secondary">{`${chosen.length}명 선택`}</Text>
                        <HStack gap={1}>
                          <Button
                            label="전체 선택"
                            size="sm"
                            onClick={() =>
                              select(
                                visible.map((r) => r.key),
                                true,
                              )
                            }
                          />
                          <Button
                            label="선택 해제"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              select(
                                visible.map((r) => r.key),
                                false,
                              )
                            }
                          />
                        </HStack>
                      </HStack>
                      {visible.length === 0 ? (
                        <Text color="secondary">해당하는 사람이 없어요.</Text>
                      ) : (
                        // key가 바뀌면 다시 만들어져, 거르는 조건을 바꾼 목록이 처음부터 보인다
                        <VStack
                          key={`${filter}:${q}`}
                          isScrollable
                          // 옆 카드가 있으면 명단 길이와 상관없이 카드에 남은 높이를 채운다
                          style={isWide ? { flex: `1 0 ${LIST_HEIGHT}`, height: 0 } : { maxHeight: LIST_HEIGHT }}
                        >
                          <List hasDividers density="compact">
                            {visible.map((r) => (
                              <CheckboxListItem
                                key={r.key}
                                label={
                                  <HStack gap={2} align="center" wrap="wrap">
                                    <Text weight="bold">{r.name}</Text>
                                    <Text type="supporting" color="secondary" hasTabularNumbers>
                                      {fmtPhone(r.phone)}
                                    </Text>
                                  </HStack>
                                }
                                aria-label={`${r.name} ${fmtPhone(r.phone)}`}
                                description={
                                  <Text type="supporting" color="secondary">
                                    {r.sub}
                                  </Text>
                                }
                                isChecked={selected.includes(r.key)}
                                onCheck={(on) => select([r.key], on)}
                              />
                            ))}
                          </List>
                        </VStack>
                      )}
                    </VStack>
                  </Card>
                </Grid>
                <Card>
                  <VStack gap={3}>
                    <Heading level={4} accessibilityLevel={2} weight="bold">
                      ③ 보내기
                    </Heading>
                    {!body.trim() || !chosen.length ? (
                      <Text type="supporting" color="secondary">
                        문구를 고르고 받는 사람을 선택하면 사람별 미리보기가 여기에 나와요.
                      </Text>
                    ) : (
                      <Grid columns={columns} gap={6} align="start">
                        {chosen.map((r) => (
                          <Preview
                            key={r.key}
                            code={dashboard.studio.code}
                            row={r}
                            message={fillTpl(dashboard, body, r.vars)}
                            isSent={sent.includes(`${r.key}:${body}`)}
                            onSent={() => setSent((now) => [...now, `${r.key}:${body}`])}
                            reload={reload}
                          />
                        ))}
                      </Grid>
                    )}
                  </VStack>
                </Card>
              </>
            ),
          },
          {
            key: 'templates',
            label: '문구 관리',
            content: <TemplateManager dashboard={dashboard} drafts={drafts} tone={tone} onTone={setTone} reload={reload} />,
          },
        ]}
      />
    </VStack>
  );
}

type PreviewProps = {
  code: string;
  row: Row;
  message: string;
  isSent: boolean;
  onSent: () => void;
  reload: () => Promise<void>;
};

function Preview({ code, row, message, isSent, onSent, reload }: PreviewProps) {
  const { send } = useShare();
  const [busy, run] = useBusy(`message:${code}:${row.key}`);
  const missing = [...new Set(message.match(/\{[a-z_]+\}/g) || [])];
  const deliver = (channel: 'SMS' | 'SHARE' | 'COPY') =>
    run(async () => {
      const done = await send(channel, message, { phone: row.phone, memberId: row.memberId, reason: 'MESSAGE' });
      if (done) onSent();
      if (row.memberId) await reload();
    });

  return (
    <VStack gap={2}>
      <HStack gap={2} justify="between" align="center">
        <StackItem size="fill">
          <HStack gap={2} align="center" wrap="wrap">
            <Text weight="bold">{row.name}</Text>
            <Text type="supporting" color="secondary" hasTabularNumbers>
              {fmtPhone(row.phone)}
            </Text>
          </HStack>
        </StackItem>
        {isSent && <Token label="보냄" color="green" />}
      </HStack>
      <MessageBox message={message} />
      {missing.length > 0 && <Banner status="warning" title={`채워지지 않은 항목: ${missing.join(' ')}`} />}
      <HStack gap={2} wrap="wrap">
        <Button label={`${row.name} 문자로 안내`} variant="primary" isDisabled={busy} onClick={() => deliver('SMS')}>
          문자로 안내
        </Button>
        <Button label={`${row.name} 카톡 등으로 안내`} isDisabled={busy} onClick={() => deliver('SHARE')}>
          카톡 등으로 안내
        </Button>
        <Button label={`${row.name} 문구 복사`} variant="ghost" isDisabled={busy} onClick={() => deliver('COPY')}>
          문구 복사
        </Button>
      </HStack>
    </VStack>
  );
}
