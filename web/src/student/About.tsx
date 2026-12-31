import { AspectRatio } from '@astryxdesign/core/AspectRatio';
import { Avatar } from '@astryxdesign/core/Avatar';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Carousel } from '@astryxdesign/core/Carousel';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { WEEKDAYS, won } from '../lib/format';
import { isIntroCheckPending, navigate } from '../lib/route';
import type { About as AboutData, AboutClass, AboutProduct, Studio } from '../lib/types';
import { useErrorToast } from '../lib/useErrorToast';
import { ContactButtons } from '../shared/ContactButtons';
import { Directions } from '../shared/Directions';

const PASS_TYPE_NOTES = {
  BOTH: '횟수권 — 정해진 횟수를 기간 안에 써요',
  WEEKLY: '주 N회권 — 매주 정해진 횟수까지 나와요',
  PERIOD: '기간권 — 기간 안에 자유롭게 나와요',
};

const isHttpsLink = (url: string) => /^https:\/\/[^\s\x00-\x1f\x7f]+$/.test(url);

const productCondition = (p: AboutProduct) =>
  p.pass_type === 'BOTH'
    ? `${p.total_count}회 · ${p.days}일`
    : p.pass_type === 'WEEKLY'
      ? `주 ${p.weekly_limit}회 · ${p.days}일`
      : `${p.days}일 자유`;

function classToken(c: AboutClass, weekday: number) {
  const closed = c.closed_this_week.some((day) => new Date(`${day}T00:00:00`).getDay() === weekday % 7);
  if (closed) return <Token label="이번 주 휴강" color="red" />;
  return c.allow_trial ? <Token label={`체험 가능 · ${won(c.trial_price)}`} color="green" /> : undefined;
}

type SectionProps = { title: string; body: string; avatar?: ReactNode; children?: ReactNode };

function TextSection({ title, body, avatar, children }: SectionProps) {
  if (!body && !avatar && !children) return null;
  return (
    <Card variant="transparent">
      <VStack gap={2}>
        <HStack gap={2} align="center">
          {avatar}
          <Text weight="bold">{title}</Text>
        </HStack>
        {children}
        <Text>
          {body.split('\n').map((line, i) => (
            <Fragment key={i}>
              {i > 0 && <br />}
              {line}
            </Fragment>
          ))}
        </Text>
      </VStack>
    </Card>
  );
}

export function About({ studio }: { studio: Studio }) {
  const showError = useErrorToast();
  const [about, setAbout] = useState<AboutData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    api<AboutData>('/api/public/about').then(
      (data) => {
        if (stale) return;
        setAbout(data);
        const hasIntro = [
          data.intro_tagline,
          data.intro_studio,
          data.intro_instructor,
          data.studio_guide,
          data.address,
          data.link_instagram,
          data.link_kakao,
          data.link_map,
          data.photos.profile,
          data.photos.logo,
          data.photos.studio.length,
          data.classes.length,
        ].some(Boolean);
        if (!hasIntro && isIntroCheckPending()) navigate({ mode: 'qr' }, true);
      },
      (e: Error) => {
        if (stale) return;
        setFailed(true);
        showError(e.message);
      },
    );
    return () => {
      stale = true;
    };
  }, [attempt, showError]);

  if (failed) {
    return (
      <EmptyState
        title="소개를 불러오지 못했어요"
        actions={
          <Button
            label="다시 불러오기"
            variant="primary"
            size="lg"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        }
      />
    );
  }

  if (!about) {
    return (
      <Card variant="muted">
        <VStack hAlign="center">
          <Text color="secondary">불러오는 중...</Text>
        </VStack>
      </Card>
    );
  }

  const photoUrl = (id: number) => `/api/public/photos/${id}?studio=${encodeURIComponent(studio.code)}`;
  const { profile } = about.photos;
  const days = [1, 2, 3, 4, 5, 6, 7]
    .map((d) => [d, about.classes.filter((c) => String(c.weekdays).split(',').includes(String(d)))] as const)
    .filter(([, list]) => list.length);
  const links = [
    ['인스타그램', about.link_instagram],
    ['카카오톡 채널', about.link_kakao],
    ['지도', about.link_map],
  ].filter(([, url]) => isHttpsLink(url));

  return (
    <VStack gap={4}>
      <Card variant="transparent">
        <VStack gap={2} hAlign="center">
          {about.photos.logo ? (
            <img className="about-logo" src={photoUrl(about.photos.logo)} alt={`${studio.name} 로고`} />
          ) : (
            profile && <Avatar size={96} src={photoUrl(profile)} alt={`${studio.name} 프로필 사진`} />
          )}
          <Heading level={1}>{studio.name}</Heading>
          {about.intro_tagline && <Text>{about.intro_tagline}</Text>}
          {studio.categories && (
            <Text type="supporting" color="secondary">
              {studio.categories}
            </Text>
          )}
          <ContactButtons phone={studio.phone} />
        </VStack>
      </Card>
      {about.photos.studio.length > 0 && (
        <Carousel gap={2} hasSnap hasButtons={false} label="스튜디오 사진">
          {about.photos.studio.map((id, i) => (
            <VStack key={id} width="min(75vw, calc(var(--spacing-12) * 8))">
              <Card padding={0}>
                <AspectRatio ratio={3 / 2} fit="cover">
                  <img src={photoUrl(id)} alt={`${studio.name} 스튜디오 사진 ${i + 1}`} />
                </AspectRatio>
              </Card>
            </VStack>
          ))}
        </Carousel>
      )}
      <TextSection title="스튜디오 소개" body={about.intro_studio} />
      {/* 로고가 맨 위를 차지하면 프로필 사진은 운영자 소개 옆으로 옮긴다 */}
      <TextSection
        title={studio.instructor_name || '운영자 소개'}
        body={about.intro_instructor}
        avatar={
          about.photos.logo && profile && <Avatar size={48} src={photoUrl(profile)} alt={`${studio.name} 프로필 사진`} />
        }
      />
      {days.length > 0 && (
        <Card>
          <VStack gap={2}>
            <Text weight="bold">주간 수업 시간표</Text>
            {days.map(([d, list]) => (
              <List key={d} header={<Text type="supporting" color="secondary">{`${WEEKDAYS[d]}요일`}</Text>}>
                {list.map((c, i) => (
                  <ListItem
                    key={i}
                    label={<Text display="block">{`${c.start_time} ${c.title}`}</Text>}
                    description={`${c.duration_min}분${c.one_off_date ? ' · 하루만' : ''}`}
                    endContent={classToken(c, d)}
                  />
                ))}
              </List>
            ))}
          </VStack>
        </Card>
      )}
      {about.products.length > 0 && (
        <Card>
          <VStack gap={2}>
            <Text weight="bold">수강권 · 요금</Text>
            {[...new Set(about.products.map((p) => p.pass_type))].map((type) => (
              <Text key={type} type="supporting" color="secondary">
                {PASS_TYPE_NOTES[type]}
              </Text>
            ))}
            <List>
              {about.products.map((p, i) => (
                <ListItem
                  key={i}
                  label={<Text display="block">{p.title}</Text>}
                  description={productCondition(p)}
                  endContent={<Text hasTabularNumbers>{won(p.price)}</Text>}
                />
              ))}
            </List>
          </VStack>
        </Card>
      )}
      <TextSection title={about.address ? '찾아오시는 길' : '위치 · 주차 · 복장 안내'} body={about.studio_guide}>
        {about.address && <Directions address={about.address} />}
      </TextSection>
      {links.length > 0 && (
        <HStack gap={2} wrap="wrap">
          {links.map(([label, url]) => (
            <Button key={label} label={label} href={url} target="_blank" rel="noopener noreferrer" />
          ))}
        </HStack>
      )}
      {about.classes.some((c) => c.allow_trial) ? (
        <Button label="1회 체험 신청" variant="primary" size="lg" onClick={() => navigate({ mode: 'trial' })} />
      ) : (
        <Card variant="muted">
          <VStack hAlign="center">
            <Text color="secondary">지금은 체험 신청을 받지 않아요.</Text>
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
