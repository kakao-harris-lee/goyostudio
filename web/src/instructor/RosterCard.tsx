import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useToast } from '@astryxdesign/core/Toast';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import { api } from '../lib/api';
import { readRoute } from '../lib/route';
import type { Attendee, Dashboard, InstructorMember, Roster } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { useAction } from './useAction';

const CHECK = {
  NORMAL: ['정상', 'green'],
  EXPIRING: ['만료 임박', 'yellow'],
  OVERDUE_VISIT: ['만료·초과', 'red'],
  MAKEUP_APPROVED: ['보강 인정', 'gray'],
} as const;

const monthDay = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

type RosterClass = Roster['classes'][number];

type Props = {
  dashboard: Dashboard;
  roster: Roster;
  onShift: (step: number) => void;
  reload: () => Promise<void>;
};

export function RosterCard({ dashboard, roster, onShift, reload }: Props) {
  const [opened, setOpened] = useState<{ date: string; keys: (number | 'others')[] }>({ date: '', keys: [] });
  const [adding, setAdding] = useState<number>();
  const back = Math.round((Date.parse(dashboard.today) - Date.parse(roster.date)) / 86400000);
  const isToday = back === 0;
  const dayLabel = isToday
    ? '오늘'
    : `${monthDay(roster.date)} (${'일월화수목금토'[new Date(`${roster.date}T00:00:00`).getDay()]})`;
  const shift = (step: number) => {
    setOpened({ date: '', keys: [] });
    onShift(step);
  };
  const openKeys = opened.date === roster.date ? opened.keys : [];
  const toggle = (key: number | 'others') =>
    setOpened({
      date: roster.date,
      keys: openKeys.includes(key) ? openKeys.filter((k) => k !== key) : [...openKeys, key],
    });
  const chevron = (key: number | 'others') => <Icon icon={openKeys.includes(key) ? 'chevronDown' : 'chevronRight'} />;
  const attendees = (list: Attendee[]) =>
    list.map((x) => (
      <AttendeeRow key={x.log_id} dashboard={dashboard} attendee={x} date={roster.date} reload={reload} />
    ));
  const target = roster.classes.find((c) => c.id === adding);

  return (
    <Card>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="center">
          <Heading level={2}>{isToday ? '오늘 수업' : '지난 수업'}</Heading>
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
        <List hasDividers>
          {roster.classes.map((k) => (
            <VStack key={k.id} gap={0}>
              <ListItem
                label={<Text>{`${k.start_time} ${k.title}`}</Text>}
                description={`출석 ${k.attendees.length}명${k.trials.length ? ` · 체험 ${k.trials.length}명` : ''}`}
                startContent={chevron(k.id)}
                endContent={<Button label="＋ 출석 추가" onClick={() => setAdding(k.id)} />}
                onClick={() => toggle(k.id)}
              />
              {openKeys.includes(k.id) && (
                <List density="compact">
                  {attendees(k.attendees)}
                  {k.trials.map((name, i) => (
                    <ListItem key={`trial-${i}`} label={name} endContent={<Token label="체험" color="blue" />} />
                  ))}
                  {!k.attendees.length && !k.trials.length && <ListItem label="아직 출석한 사람이 없어요" />}
                </List>
              )}
            </VStack>
          ))}
          {roster.others.length > 0 && (
            <VStack gap={0}>
              <ListItem
                label="자율/기타"
                description={`출석 ${roster.others.length}명`}
                startContent={chevron('others')}
                onClick={() => toggle('others')}
              />
              {openKeys.includes('others') && <List density="compact">{attendees(roster.others)}</List>}
            </VStack>
          )}
        </List>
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

type AttendeeProps = { dashboard: Dashboard; attendee: Attendee; date: string; reload: () => Promise<void> };

function AttendeeRow({ dashboard, attendee: x, date, reload }: AttendeeProps) {
  const toast = useToast();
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
            <Button label="취소" variant="ghost" isLoading={busy} onClick={() => setConfirming(true)} />
          </HStack>
        }
      />
      <AlertDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={`${x.name}님의 출석을 취소할까요?`}
        description="차감된 횟수는 돌려줘요."
        cancelLabel="취소"
        actionLabel="확인"
        onAction={() => {
          setConfirming(false);
          run(async () => {
            await attempt(async () => {
              await api(`/api/attendance/${x.log_id}`, { method: 'DELETE' });
              toast({ body: '출석을 취소했어요.' });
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
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520} padding={4}>
      <VStack gap={3}>
        <HStack gap={2} justify="between" align="center">
          <Heading level={2}>{`${row.start_time} ${row.title} 출석 추가`}</Heading>
          <Button label="닫기" variant="ghost" onClick={onClose} />
        </HStack>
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
  const toast = useToast();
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
        cancelLabel="취소"
        actionLabel="확인"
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
              toast({
                body:
                  res.check_status === 'OVERDUE_VISIT'
                    ? '차감 없이 기록만 남겼어요. 수강권 상태를 확인해 주세요.'
                    : '출석 처리했어요.',
              });
              await onDone();
            });
          });
        }}
      />
    </>
  );
}
