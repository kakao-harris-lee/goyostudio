import { EmptyState } from '@astryxdesign/core/EmptyState';
import { VStack } from '@astryxdesign/core/VStack';
import { useState } from 'react';
import type { Mode } from '../lib/route';
import type { Product, Studio } from '../lib/types';
import { ReportFooter } from '../shared/ReportFooter';
import { Pass } from './Pass';
import { EMPTY_CHECKIN, Qr } from './Qr';

type Props = { studio: Studio; products: Product[]; isInstructor: boolean; mode: Mode };

export function StudentScreens({ studio, products, isInstructor, mode }: Props) {
  // 탭을 오가도 출석 결과가 남아야 해서 출석 화면 바깥에 둔다
  const [checkin, setCheckin] = useState(EMPTY_CHECKIN);
  return (
    <VStack gap={4}>
      {mode === 'qr' ? (
        <Qr studio={studio} products={products} isInstructor={isInstructor} state={checkin} setState={setCheckin} />
      ) : mode === 'pass' ? (
        <Pass studio={studio} products={products} />
      ) : (
        <EmptyState title="준비 중인 화면이에요" />
      )}
      {!studio.is_demo && <ReportFooter />}
    </VStack>
  );
}
