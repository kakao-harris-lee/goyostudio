import { Button } from '@astryxdesign/core/Button';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { lazy, useState } from 'react';
import { navigate, type Mode } from '../lib/route';
import type { Product, Studio } from '../lib/types';
import { LoadBoundary } from '../shared/LoadBoundary';
import { ReportFooter } from '../shared/ReportFooter';
import { Pass } from './Pass';
import { EMPTY_CHECKIN, Qr } from './Qr';
import { initialRegister, initialTrial } from './savedState';

const About = lazy(() => import('./About').then((m) => ({ default: m.About })));
const Register = lazy(() => import('./Register').then((m) => ({ default: m.Register })));
const Trial = lazy(() => import('./Trial').then((m) => ({ default: m.Trial })));

type Props = { studio: Studio; products: Product[]; isInstructor: boolean; mode: Mode };

export function StudentScreens({ studio, products, isInstructor, mode }: Props) {
  // 탭을 오가도 출석 결과가 남아야 해서 출석 화면 바깥에 둔다
  const [checkin, setCheckin] = useState(EMPTY_CHECKIN);
  const [trial, setTrial] = useState(() => initialTrial(studio.code));
  const [register, setRegister] = useState(() => initialRegister(studio.code));
  return (
    <VStack gap={4}>
      {(mode === 'trial' || mode === 'register') && (
        <HStack>
          <Button label="스튜디오 소개 보기" variant="ghost" onClick={() => navigate({ mode: 'about' })} />
        </HStack>
      )}
      {/* key가 없으면 한 화면의 로드 실패가 다른 탭에도 남는다 */}
      <LoadBoundary key={mode}>
        {mode === 'qr' ? (
          <Qr studio={studio} products={products} isInstructor={isInstructor} state={checkin} setState={setCheckin} />
        ) : mode === 'pass' ? (
          <Pass studio={studio} products={products} />
        ) : mode === 'trial' ? (
          <Trial studio={studio} state={trial} setState={setTrial} />
        ) : mode === 'register' ? (
          <Register
            studio={studio}
            products={products}
            trial={trial.result}
            onRegistered={() => setTrial((prev) => ({ ...prev, result: null }))}
            state={register}
            setState={setRegister}
          />
        ) : mode === 'about' ? (
          <About studio={studio} />
        ) : (
          <EmptyState title="준비 중인 화면이에요" />
        )}
      </LoadBoundary>
      {!studio.is_demo && <ReportFooter />}
    </VStack>
  );
}
