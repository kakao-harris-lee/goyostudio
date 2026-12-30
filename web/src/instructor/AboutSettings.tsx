import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { FileInput } from '@astryxdesign/core/FileInput';
import { HStack } from '@astryxdesign/core/HStack';
import { List } from '@astryxdesign/core/List';
import { StackItem } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import { Thumbnail } from '@astryxdesign/core/Thumbnail';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { navigate, readRoute } from '../lib/route';
import { studioLink } from '../lib/templates';
import type { About, Dashboard } from '../lib/types';
import { useBusy } from '../lib/useBusy';
import { DetailTip } from './DetailTip';
import { shownValue } from './flow';
import { QrPoster } from './QrPoster';
import { INTRO_STEPS } from './settingsFlow';
import { useInstructorToast } from './toasts';
import { useAction } from './useAction';
import { useShare } from './useShare';
import { SummaryRow } from './Wizard';

type Kind = 'PROFILE' | 'LOGO' | 'STUDIO';
type Photos = About['photos'];

const PHOTO_MAX_BYTES = 600 * 1024;
const STUDIO_PHOTO_MAX = 5;

// 로고는 투명 배경을 살리려고 JPEG가 아닌 파일을 PNG로 줄인다. PNG는 화질을 낮출 수 없어 크기를 줄여 용량을 맞춘다
function resizeImage(file: File, maxSide: number, type: 'image/jpeg' | 'image/png') {
  return new Promise<Blob>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('사진을 열 수 없어요.'));
    };
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      const encode = (side: number, quality: number) => {
        const scale = Math.min(1, side / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
          (blob) => {
            if (!blob) reject(new Error('사진을 처리하지 못했어요.'));
            else if (blob.size <= PHOTO_MAX_BYTES) resolve(blob);
            else if (type === 'image/png' && side > 200) encode(side * 0.7, quality);
            else if (type === 'image/jpeg' && quality > 0.5) encode(side, quality - 0.2);
            else resolve(blob);
          },
          type,
          quality,
        );
      };
      encode(maxSide, 0.85);
    };
    img.src = url;
  });
}

type Props = { dashboard: Dashboard; visit: number; onEdit: (key: string) => void };

export function AboutSettings({ dashboard, visit, onEdit }: Props) {
  const { studio } = dashboard;
  const { showError } = useInstructorToast();
  const { send, copy } = useShare();
  const [showQr, setShowQr] = useState(false);
  const [photos, setPhotos] = useState<Photos>();
  const link = studioLink('about', studio.code);
  const values = studio as unknown as Record<string, unknown>;
  const items = studio.is_demo ? INTRO_STEPS.slice(0, 3) : INTRO_STEPS;
  const empty = !studio.intro_tagline && !studio.intro_studio && !studio.intro_instructor;

  useEffect(() => {
    let stale = false;
    api<About>('/api/public/about').then(
      (data) => !stale && setPhotos(data.photos),
      (e: Error) => !stale && showError(e.message),
    );
    return () => {
      stale = true;
    };
  }, [visit, showError]);

  return (
    <>
      <Card variant="muted">
        <VStack gap={2}>
          <DetailTip label="소개 페이지 링크" lines={[link]}>
            <Text weight="bold" color="accent">
              소개 페이지 링크
            </Text>
          </DetailTip>
          <HStack gap={2} wrap="wrap">
            <Button label="QR 보기" variant="primary" onClick={() => setShowQr(true)} />
            <Button label="미리보기" onClick={() => navigate({ mode: 'about' })} />
            <Button label="링크 복사" onClick={() => copy(link, '소개 링크를 복사했어요.')} />
            <Button label="공유" onClick={() => send('SHARE', `[${studio.name}] 스튜디오 소개 링크입니다 :)\n${link}`)} />
          </HStack>
        </VStack>
      </Card>
      <Card>
        <VStack gap={2}>
          <Text weight="bold">소개 페이지</Text>
          {empty && (
            <Text type="supporting" color="secondary">
              아직 소개글이 없어요.
            </Text>
          )}
          <List hasDividers>
            {items.map((s) => (
              <SummaryRow
                key={s.key}
                label={s.label!}
                value={shownValue(s, values[s.key])}
                onClick={() => onEdit(s.key)}
              />
            ))}
          </List>
          {studio.is_demo ? (
            <Text type="supporting" color="secondary">
              사진과 링크는 데모에서는 쓸 수 없어요.
            </Text>
          ) : (
            photos && <PhotoSettings code={studio.code} photos={photos} onPhotos={setPhotos} />
          )}
        </VStack>
      </Card>
      {showQr && <QrPoster studio={studio} mode="about" onClose={() => setShowQr(false)} />}
    </>
  );
}

type PhotoProps = { code: string; photos: Photos; onPhotos: (photos: Photos) => void };

function PhotoSettings({ code, photos, onPhotos }: PhotoProps) {
  const { notify } = useInstructorToast();
  const attempt = useAction();
  const [profileBusy, runProfile] = useBusy(`photo:${code}:PROFILE`);
  const [logoBusy, runLogo] = useBusy(`photo:${code}:LOGO`);
  const [studioBusy, runStudio] = useBusy(`photo:${code}:STUDIO`);
  const [deleting, runDelete] = useBusy(`photo-delete:${code}`);
  const [confirming, setConfirming] = useState<number>();
  const profileRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const studioRef = useRef<HTMLDivElement>(null);
  const refs = { PROFILE: profileRef, LOGO: logoRef, STUDIO: studioRef };
  const runs = { PROFILE: runProfile, LOGO: runLogo, STUDIO: runStudio };
  const refocus = useRef<Kind>(undefined);

  useLayoutEffect(() => {
    if (!refocus.current || profileBusy || logoBusy || studioBusy || deleting) return;
    const section = refs[refocus.current].current;
    refocus.current = undefined;
    // 누른 조작 요소가 사라지거나 잠겨 포커스를 잃었을 때만 되돌린다
    if (!section || (document.activeElement !== document.body && document.activeElement?.getAttribute('tabindex') !== '-1'))
      return;
    const picker = section.querySelector<HTMLElement>('[tabindex="0"]');
    (picker ?? [...section.querySelectorAll('button')].at(-1))?.focus();
  }, [photos, profileBusy, logoBusy, studioBusy, deleting]);

  const upload = (kind: Kind, file: File) =>
    runs[kind](async () => {
      await attempt(async () => {
        const form = new FormData();
        form.append('kind', kind);
        const type = kind === 'LOGO' && file.type !== 'image/jpeg' ? 'image/png' : 'image/jpeg';
        form.append('file', await resizeImage(file, kind === 'STUDIO' ? 1280 : kind === 'LOGO' ? 800 : 640, type), 'photo');
        // 사진을 줄이는 사이에 다른 스튜디오로 옮겼으면 그 스튜디오에 올리지 않는다
        if (code !== readRoute().studio) return;
        const res = await api<{ photos: Photos }>('/api/studio/photos', { method: 'POST', body: form });
        if (code !== readRoute().studio) return;
        refocus.current = kind;
        onPhotos(res.photos);
        notify('사진을 올렸어요.');
      });
    });
  const remove = (id: number) =>
    runDelete(async () => {
      await attempt(async () => {
        const res = await api<{ photos: Photos }>(`/api/studio/photos/${id}`, { method: 'DELETE' });
        if (code !== readRoute().studio) return;
        refocus.current = id === photos.profile ? 'PROFILE' : id === photos.logo ? 'LOGO' : 'STUDIO';
        onPhotos(res.photos);
      });
    });

  const image = (id: number, alt: string) => (
    <Thumbnail
      src={`/api/public/photos/${id}?studio=${encodeURIComponent(code)}`}
      alt={alt}
      className={id === photos.logo ? 'logo-thumbnail' : undefined}
    />
  );
  const removeButton = (id: number, alt: string) => (
    <Button label={`${alt} 삭제`} variant="destructive" size="sm" isDisabled={deleting} onClick={() => setConfirming(id)}>
      삭제
    </Button>
  );
  const picker = (kind: Kind, label: string, action: string, busy: boolean) => (
    <FileInput
      label={label}
      isLabelHidden
      placeholder={action}
      accept="image/*"
      value={null}
      isLoading={busy}
      isDisabled={busy}
      onChange={(file) => file && upload(kind, file as File)}
    />
  );

  const single = (kind: 'PROFILE' | 'LOGO', label: string, id: number | null, busy: boolean, tip?: string) => (
    <VStack ref={refs[kind]} gap={2}>
      <DetailTip label={label} lines={[tip]}>
        <Text type="supporting" color="secondary">
          {label}
        </Text>
      </DetailTip>
      {/* 사진 유무로 FileInput의 트리 위치가 바뀌면 다시 마운트되어 포커스를 잃는다 */}
      <Card variant="muted" padding={2}>
        <HStack gap={2} align="center">
          {id && image(id, label)}
          <StackItem size="fill">{picker(kind, label, id ? '바꾸기' : '추가', busy)}</StackItem>
          {id && removeButton(id, label)}
        </HStack>
      </Card>
    </VStack>
  );

  return (
    <VStack gap={3}>
      {single('LOGO', '로고', photos.logo, logoBusy, '소개 페이지와 QR 출력 페이지 위쪽에 보여요. 없어도 돼요.')}
      {single('PROFILE', '프로필 사진', photos.profile, profileBusy)}
      <VStack ref={studioRef} gap={2}>
        <Text type="supporting" color="secondary">
          {`스튜디오 사진 (${photos.studio.length}/${STUDIO_PHOTO_MAX})`}
        </Text>
        {photos.studio.length > 0 && (
          <HStack gap={2} wrap="wrap">
            {photos.studio.map((id, i) => (
              <Card key={id} variant="muted" padding={2}>
                <VStack gap={1} hAlign="center">
                  {image(id, `스튜디오 사진 ${i + 1}`)}
                  {removeButton(id, `스튜디오 사진 ${i + 1}`)}
                </VStack>
              </Card>
            ))}
          </HStack>
        )}
        {photos.studio.length < STUDIO_PHOTO_MAX && picker('STUDIO', '스튜디오 사진', '추가', studioBusy)}
      </VStack>
      <AlertDialog
        isOpen={confirming !== undefined}
        onOpenChange={() => setConfirming(undefined)}
        title="이 사진을 삭제할까요?"
        description=""
        cancelLabel="닫기"
        actionLabel="삭제"
        onAction={() => {
          const id = confirming!;
          setConfirming(undefined);
          remove(id);
        }}
      />
    </VStack>
  );
}
