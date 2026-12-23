import { Button } from '@astryxdesign/core/Button';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { useEffect, useState } from 'react';
import { navigate, type Mode } from '../lib/route';
import type { Product, Studio } from '../lib/types';
import { LegalLinks } from '../shared/LegalLinks';
import { lazyScreen, LoadBoundary } from '../shared/LoadBoundary';
import { ReportFooter } from '../shared/ReportFooter';
import { Pass } from './Pass';
import { EMPTY_CHECKIN, Qr } from './Qr';
import { initialRegister, initialTrial } from './savedState';

const About = lazyScreen(() => import('./About').then((m) => m.About));
const Register = lazyScreen(() => import('./Register').then((m) => m.Register));
const Trial = lazyScreen(() => import('./Trial').then((m) => m.Trial));

type Props = { studio: Studio; products: Product[]; isInstructor: boolean; mode: Mode };

export function StudentScreens({ studio, products, isInstructor, mode }: Props) {
  // 탭을 오가도 출석 결과가 남아야 해서 출석 화면 바깥에 둔다
  const [checkin, setCheckin] = useState(EMPTY_CHECKIN);
  const [trial, setTrial] = useState(() => initialTrial(studio.code));
  const [register, setRegister] = useState(() => initialRegister(studio.code));
  // 여럿이 쓰는 기기에서 앞사람의 건강 정보 동의와 증상이 다음 사람에게 보이지 않게 한다
  useEffect(() => {
    const cleared = { symptoms: [], healthAgreed: false };
    setTrial((prev) => ({ ...prev, ...cleared }));
    setRegister((prev) => ({ ...prev, ...cleared }));
  }, [mode]);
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
        ) : (
          <About studio={studio} />
        )}
      </LoadBoundary>
      {!studio.is_demo && <ReportFooter />}
      <LegalLinks />
    </VStack>
  );
}
