import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import { HStack } from '@astryxdesign/core/HStack';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { api } from '../lib/api';
import type { Dashboard, MessageTemplate } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { MessageBox } from './MessageBox';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { useShare } from './useShare';

const TPL_VARS = [
  ['{name}', '회원명'],
  ['{studio}', '스튜디오'],
  ['{end_date}', '만료일'],
  ['{remain}', '잔여'],
  ['{status_label}', '상태'],
  ['{bank_info}', '계좌'],
  ['{studio_address}', '주소'],
  ['{studio_guide}', '위치·주차'],
  ['{target_date}', '날짜'],
  ['{start_time}', '시간'],
  ['{class_title}', '수업명'],
  ['{reason}', '사유'],
  ['{link}', '링크'],
  ['{pass_link}', '내 수강권 링크'],
  ['{price}', '체험비'],
];

type ChipProps = {
  textarea: RefObject<HTMLTextAreaElement | null>;
  hasReason?: boolean;
  onInsert: (value: string) => void;
};

export function VarChips({ textarea, hasReason, onInsert }: ChipProps) {
  const insert = (token: string) => {
    const el = textarea.current!;
    const { selectionStart: start, selectionEnd: end, value } = el;
    // 커서는 새 값이 DOM에 들어간 뒤에 옮겨야 한다
    flushSync(() => onInsert(value.slice(0, start) + token + value.slice(end)));
    el.focus();
    el.setSelectionRange(start + token.length, start + token.length);
  };
  return (
    <HStack gap={1} wrap="wrap">
      {TPL_VARS.filter(([token]) => hasReason || token !== '{reason}').map(([token, label]) => (
        <Button key={token} label={label} size="sm" onClick={() => insert(token)} />
      ))}
    </HStack>
  );
}

const TONES = [
  ['soft', '부드럽게'],
  ['plain', '담백하게'],
];

export function ToneToggle({ tone, onTone }: { tone: string; onTone: (tone: string) => void }) {
  return (
    <SegmentedControl label="말투" value={tone} onChange={onTone}>
      {TONES.map(([value, label]) => (
        <SegmentedControlItem key={value} value={value} label={label} />
      ))}
    </SegmentedControl>
  );
}

type Draft = { title: string; body: string };

// 구역을 옮겨도 쓰던 문구가 남고, 그 사이에 끝난 저장도 편집을 닫을 수 있게 메시지 화면이 들고 있는다
export function useTemplateDrafts() {
  const [editing, setEditing] = useState<Draft & { id: number }>();
  const [added, setAdded] = useState<Draft>({ title: '', body: '' });
  return { editing, setEditing, added, setAdded };
}

type Props = {
  dashboard: Dashboard;
  drafts: ReturnType<typeof useTemplateDrafts>;
  tone: string;
  onTone: (tone: string) => void;
  reload: () => Promise<void>;
};

export function TemplateManager({ dashboard, drafts, tone, onTone, reload }: Props) {
  const { editing, setEditing, added, setAdded } = drafts;
  const columns = useMediaQuery('(min-width: 768px)') ? 2 : 1;
  const { code } = dashboard.studio;

  return (
    <>
      <HStack>
        <ToneToggle tone={tone} onTone={onTone} />
      </HStack>
      <Grid columns={columns} gap={3} align="start" data-reveal>
        {dashboard.templates
          .filter((t) => t.tone === tone)
          .map((t) => (
            <TemplateCard
              key={t.id}
              code={code}
              template={t}
              draft={editing?.id === t.id ? editing : undefined}
              onEdit={(on) =>
                setEditing((cur) => (on ? { id: t.id, title: t.title, body: t.body } : cur?.id === t.id ? undefined : cur))
              }
              onDraft={(patch) => setEditing((cur) => (cur?.id === t.id ? { ...cur, ...patch } : cur))}
              reload={reload}
            />
          ))}
        <NewTemplate code={code} tone={tone} draft={added} onDraft={setAdded} reload={reload} />
      </Grid>
    </>
  );
}

type CardProps = {
  code: string;
  template: MessageTemplate;
  draft?: Draft;
  onEdit: (on: boolean) => void;
  onDraft: (patch: Partial<Draft>) => void;
  reload: () => Promise<void>;
};

function TemplateCard({ code, template: t, draft, onEdit, onDraft, reload }: CardProps) {
  const isEditing = !!draft;
  const { copy } = useShare();
  return (
    <Card padding={3}>
      <VStack gap={2}>
        <HStack gap={2} justify="between" align="start">
          <StackItem size="fill">
            <HStack gap={2} align="center" wrap="wrap">
              <Text weight="bold">{t.title}</Text>
              {!!t.is_custom && !!t.is_builtin && <Token label="수정됨" color="blue" />}
            </HStack>
          </StackItem>
          <HStack gap={1}>
            <Button label={`${t.title} 복사`} size="sm" variant="ghost" onClick={() => copy(t.body, '문구를 복사했어요.')}>
              복사
            </Button>
            <Button label={`${t.title} ${isEditing ? '닫기' : '편집'}`} size="sm" onClick={() => onEdit(!isEditing)}>
              {isEditing ? '닫기' : '편집'}
            </Button>
          </HStack>
        </HStack>
        {draft ? (
          <TemplateEditor code={code} template={t} draft={draft} onDraft={onDraft} onClose={() => onEdit(false)} reload={reload} />
        ) : (
          <MessageBox message={t.body} />
        )}
      </VStack>
    </Card>
  );
}

type EditorProps = {
  code: string;
  template: MessageTemplate;
  draft: Draft;
  onDraft: (patch: Partial<Draft>) => void;
  onClose: () => void;
  reload: () => Promise<void>;
};

function TemplateEditor({ code, template: t, draft: { title, body }, onDraft, onClose, reload }: EditorProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const [busy, run] = useBusy(`template:${code}:${t.id}`);
  const setBody = (next: string) => onDraft({ body: next });
  const [confirming, setConfirming] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);

  const change = (path: string, init: RequestInit, done?: string) =>
    run(async () => {
      await attempt(async () => {
        await api(`/api/templates/${t.id}${path}`, init);
        if (done) notify(done);
        onClose();
        await reload();
      });
    });

  return (
    <VStack gap={2}>
      <TextInput label="문구 이름" value={title} onChange={(value) => onDraft({ title: value.slice(0, 40) })} />
      <Text type="supporting" color="secondary">
        넣을 수 있는 항목 (누르면 문구에 들어가요)
      </Text>
      <VarChips textarea={textarea} hasReason={t.code === 'RENEWAL_REJECT'} onInsert={setBody} />
      <TextArea
        ref={textarea}
        label="문구 내용"
        isLabelHidden
        rows={4}
        htmlMaxLength={1000}
        value={body}
        onChange={setBody}
      />
      <HStack gap={2} wrap="wrap">
        <Button
          label="저장"
          variant="primary"
          isLoading={busy}
          onClick={() => change('', { method: 'PUT', body: JSON.stringify({ title, body }) }, '문구를 저장했어요.')}
        />
        {t.is_builtin ? (
          <Button
            label="기본 문구로 되돌리기"
            isDisabled={busy}
            onClick={() => change('/reset', { method: 'POST' }, '기본 문구로 되돌렸어요.')}
          />
        ) : (
          <Button label="삭제" variant="destructive" isDisabled={busy} onClick={() => setConfirming(true)} />
        )}
      </HStack>
      <AlertDialog
        isOpen={confirming}
        onOpenChange={() => setConfirming(false)}
        title="직접 만든 이 문구를 삭제할까요?"
        description=""
        cancelLabel="닫기"
        actionLabel="삭제"
        onAction={() => {
          setConfirming(false);
          change('', { method: 'DELETE' });
        }}
      />
    </VStack>
  );
}

type NewProps = {
  code: string;
  tone: string;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  reload: () => Promise<void>;
};

function NewTemplate({ code, tone, draft, onDraft, reload }: NewProps) {
  const { title, body } = draft;
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const [busy, run] = useBusy(`template-new:${code}`);
  const add = () =>
    run(async () => {
      await attempt(async () => {
        await api('/api/templates', {
          method: 'POST',
          body: JSON.stringify({ title: title.trim(), body: body.trim(), tone }),
        });
        onDraft({ title: '', body: '' });
        notify('새 안내 문구를 추가했어요.');
        await reload();
      });
    });
  return (
    <Card>
      <VStack gap={2}>
        <Text weight="bold">새 문구 만들기</Text>
        <TextInput
          label="문구 이름"
          placeholder="예: 1:1 개인레슨 안내"
          value={title}
          onChange={(value) => onDraft({ title: value.slice(0, 40), body })}
        />
        <TextArea label="내용" rows={2} htmlMaxLength={1000} placeholder="{name}님, ..." value={body} onChange={(value) => onDraft({ title, body: value })} />
        <Button label="문구 추가" isLoading={busy} onClick={add} />
      </VStack>
    </Card>
  );
}
