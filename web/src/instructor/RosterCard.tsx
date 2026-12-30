import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Layout, LayoutContent } from '@astryxdesign/core/Layout';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { monthDay } from '../lib/format';
import { readRoute } from '../lib/route';
import type { Attendee, Dashboard, InstructorMember, Roster } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useKept } from './kept';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';

const CHECK = {
  NORMAL: ['정상', 'green'],
  EXPIRING: ['만료 임박', 'yellow'],
  OVERDUE_VISIT: ['만료·초과', 'red'],
  MAKEUP_APPROVED: ['보강 인정', 'gray'],
} as const;

type RosterClass = Roster['classes'][number];

type Props = {
  dashboard: Dashboard;
  roster: Roster;
  onShift: (step: number) => void;
  reload: () => Promise<void>;
};

export function RosterCard({ dashboard, roster, onShift, reload }: Props) {
  const [opened, setOpened] = useKept<{ date: string; keys: (number | 'others')[] }>('care:roster', { date: '', keys: [] });
  const [adding, setAdding] = useState<number>();
  const back = Math.round((Date.parse(dashboard.today) - Date.parse(roster.date)) / 86400000);
  const isToday = back === 0;
  const dayLabel = isToday
    ? '오늘'
    : `${monthDay(roster.date)} (${'일월화수목금토'[new Date(`${roster.date}T00:00:00`).getDay()]})`;
  const shift = (step: number) => {
    setOpened({ date: '', keys: [] });
    setAdding(undefined);
    onShift(step);
  };
  const openKeys = opened.date === roster.date ? opened.keys : [];
  const toggle = (key: number | 'others') =>
    setOpened({
      date: roster.date,
      keys: openKeys.includes(key) ? openKeys.filter((k) => k !== key) : [...openKeys, key],
    });
  const attendees = (list: Attendee[]) =>
    list.map((x) => (
      <AttendeeRow key={x.log_id} dashboard={dashboard} attendee={x} date={roster.date} reload={reload} />
    ));
  const total = roster.classes.reduce((sum, k) => sum + k.attendees.length, roster.others.length);
  const target = roster.classes.find((c) => c.id === adding);

  return (
    <Card>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="center">
          <HStack gap={2} align="center" wrap="wrap">
            <Heading level={2}>{isToday ? '오늘 수업' : '지난 수업'}</Heading>
            <Text type="supporting" color="secondary">{`출석 ${total}명`}</Text>
          </HStack>
          <HStack gap={1} align="center">
            <IconButton
              label="이전 날"
              icon={<Icon icon="chevronLeft" />}
              isDisabled={back >= 6}
              onClick={() => shift(1)}
            />
            <Text type="supporting" hasTabularNumbers>
              {dayLabel}
            </Text>
            <IconButton
              label="다음 날"
              icon={<Icon icon="chevronRight" />}
              isDisabled={isToday}
              onClick={() => shift(-1)}
            />
          </HStack>
        </HStack>
        {!roster.classes.length && <Text color="secondary">이날은 수업이 없어요</Text>}
        <VStack gap={0}>
          {roster.classes.map((k, i) => (
            <VStack key={k.id} gap={0}>
              {i > 0 && <Divider />}
              <FoldRow
                label={`${k.start_time} ${k.title}`}
                description={`출석 ${k.attendees.length}명${k.trials.length ? ` · 체험 ${k.trials.length}명` : ''}`}
                endContent={<Button label={`${k.start_time} ${k.title} ＋ 출석 추가`} onClick={() => setAdding(k.id)}>
                    ＋ 출석 추가
                  </Button>}
                isOpen={openKeys.includes(k.id)}
                onToggle={() => toggle(k.id)}
              >
                {attendees(k.attendees)}
                {k.trials.map((name, i) => (
                  <ListItem key={`trial-${i}`} label={name} endContent={<Token label="체험" color="blue" />} />
                ))}
                {!k.attendees.length && !k.trials.length && <ListItem label="아직 출석한 사람이 없어요" />}
              </FoldRow>
            </VStack>
          ))}
          {roster.others.length > 0 && (
            <VStack gap={0}>
              {roster.classes.length > 0 && <Divider />}
              <FoldRow
                label="자율/기타"
                description={`출석 ${roster.others.length}명`}
                isOpen={openKeys.includes('others')}
                onToggle={() => toggle('others')}
              >
                {attendees(roster.others)}
              </FoldRow>
            </VStack>
          )}
        </VStack>
      </VStack>
      {target && (
        <AttendDialog
          dashboard={dashboard}
          date={roster.date}
          row={target}
          reload={reload}
          onClose={() => setAdding(undefined)}
          onDone={(classId) => setAdding((now) => (now === classId ? undefined : now))}
        />
      )}
    </Card>
  );
}

type FoldRowProps = {
  label: string;
  description: string;
  endContent?: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  children: ReactNode;
};

function FoldRow({ label, description, endContent, isOpen, onToggle, children }: FoldRowProps) {
  const toggleRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <List>
        <ListItem
          label={<Text>{label}</Text>}
          description={description}
          // 행에 다른 버튼이 있어, 펼침 상태는 이 버튼이 갖고 행 누름은 이 버튼으로 넘긴다
          startContent={
            <IconButton
              ref={toggleRef}
              label={`${label} 명단`}
              variant="ghost"
              icon={<Icon icon={isOpen ? 'chevronDown' : 'chevronRight'} />}
              aria-expanded={isOpen}
              onClick={onToggle}
            />
          }
          endContent={endContent}
          interactiveRef={toggleRef}
        />
      </List>
      {isOpen && (
        <List density="compact" aria-label={`${label} 명단`}>
          {children}
        </List>
      )}
    </>
  );
}

type AttendeeProps = { dashboard: Dashboard; attendee: Attendee; date: string; reload: () => Promise<void> };

function AttendeeRow({ dashboard, attendee: x, date, reload }: AttendeeProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const [busy, run] = useBusy(`attendance-cancel:${dashboard.studio.code}:${x.log_id}`);
  const [confirming, setConfirming] = useState(false);
  const [label, color] = CHECK[x.check_status];

  return (
    <>
      <ListItem
        label={x.name}
        description={`(${x.phone_last4}) · ${x.checked_at.slice(0, 10) === date ? x.checked_at.slice(11, 16) : '나중에 추가'}`}
        endContent={
          <HStack gap={2} align="center">
            {x.check_status !== 'NORMAL' && <Token label={label} color={color} />}
            <Button label={`${x.name} 출석 취소`} variant="ghost" isLoading={busy} onClick={() => setConfirming(true)}>
              취소
            </Button>
          </HStack>
        }
      />
      <AlertDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={`${x.name}님의 출석을 취소할까요?`}
        description="차감된 횟수는 돌려줘요."
        cancelLabel="닫기"
        actionLabel="출석 취소"
        onAction={() => {
          setConfirming(false);
          run(async () => {
            await attempt(async () => {
              await api(`/api/attendance/${x.log_id}`, { method: 'DELETE' });
              notify('출석을 취소했어요.');
              await reload();
            });
          });
        }}
      />
    </>
  );
}

type DialogProps = {
  dashboard: Dashboard;
  date: string;
  row: RosterClass;
  reload: () => Promise<void>;
  onClose: () => void;
  onDone: (classId: number) => void;
};

function AttendDialog({ dashboard, date, row, reload, onClose, onDone }: DialogProps) {
  const [query, setQuery] = useState('');
  const q = query.trim();
  const done = new Set(row.attendees.map((x) => x.member_id));
  const found = dashboard.members.filter(
    (m) =>
      m.status.state !== 'PENDING' &&
      !done.has(m.id) &&
      (m.name.toLowerCase().includes(q.toLowerCase()) || m.phone_last4.includes(q)),
  );

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520}>
      <Layout
        padding={4}
        header={<DialogHeader title={`${row.start_time} ${row.title} 출석 추가`} onOpenChange={onClose} />}
        content={
          <LayoutContent>
            <VStack gap={3}>
              <TextInput label="회원 검색" placeholder="이름 또는 뒤 4자리" value={query} onChange={setQuery} hasAutoFocus />
              {!q ? (
                <Text type="supporting" color="secondary">
                  이름 또는 뒤 4자리를 입력해 주세요.
                </Text>
              ) : !found.length ? (
                <Text type="supporting" color="secondary">
                  찾는 회원이 없어요.
                </Text>
              ) : (
                <List hasDividers>
                  {found.map((m) => (
                    <Candidate
                      key={m.id}
                      dashboard={dashboard}
                      member={m}
                      date={date}
                      row={row}
                      onDone={async () => {
                        onDone(row.id);
                        await reload();
                      }}
                    />
                  ))}
                </List>
              )}
            </VStack>
          </LayoutContent>
        }
      />
    </Dialog>
  );
}

type CandidateProps = {
  dashboard: Dashboard;
  member: InstructorMember;
  date: string;
  row: RosterClass;
  onDone: () => Promise<void>;
};

function Candidate({ dashboard, member, date, row, onDone }: CandidateProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const { code } = dashboard.studio;
  const [busy, run] = useBusy(`manual:${code}:${member.id}:${row.id}`);
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <ListItem
        label={`${member.name} (${member.phone_last4})`}
        endContent={
          <Text type="supporting" color="secondary">
            {member.status.label}
          </Text>
        }
        isDisabled={busy}
        onClick={() => setConfirming(true)}
      />
      <AlertDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={`${member.name}님을 ${monthDay(date)} ${row.start_time} ${row.title}에 출석 처리할까요?`}
        description={`${member.name} (${member.phone_last4}) · ${member.status.label}`}
        cancelLabel="닫기"
        actionLabel="출석 처리"
        actionVariant="primary"
        onAction={() => {
          setConfirming(false);
          run(async () => {
            await attempt(async () => {
              const res = await api<{ check_status: string }>('/api/attendance/manual', {
                method: 'POST',
                body: JSON.stringify({ member_id: member.id, date, class_id: row.id }),
              });
              if (code !== readRoute().studio) return;
              notify(
                res.check_status === 'OVERDUE_VISIT'
                  ? '차감 없이 기록만 남겼어요. 수강권 상태를 확인해 주세요.'
                  : '출석 처리했어요.',
              );
              await onDone();
            });
          });
        }}
      />
    </>
  );
}
