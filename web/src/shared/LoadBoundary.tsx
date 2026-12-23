import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Spinner } from '@astryxdesign/core/Spinner';
import { VStack } from '@astryxdesign/core/VStack';
import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { showHome } from '../lib/route';

export const loading = (
  <Center>
    <Spinner />
  </Center>
);

class ScreenLoadError extends Error {}

export function lazyScreen<P>(load: () => Promise<ComponentType<P>>) {
  return lazy(() =>
    load().then(
      (component) => ({ default: component }),
      (cause) => {
        throw new ScreenLoadError('screen chunk', { cause });
      },
    ),
  );
}

type Props = { children: ReactNode; frame?: (failure: ReactNode) => ReactNode; onHome?: () => void };

// lazy chunk를 받지 못한 오류는 잡지 않으면 화면 전체가 비고, React는 오류 경계를 클래스로만 만들 수 있다
export class LoadBoundary extends Component<Props, { failure: 'load' | 'render' | null }> {
  state = { failure: null as 'load' | 'render' | null };

  static getDerivedStateFromError(error: unknown) {
    return { failure: error instanceof ScreenLoadError ? 'load' : 'render' };
  }

  render() {
    const { children, frame = (failure) => failure, onHome } = this.props;
    const { failure } = this.state;
    if (!failure) return <Suspense fallback={frame(loading)}>{children}</Suspense>;
    return frame(
      <EmptyState
        title={failure === 'load' ? '화면을 불러오지 못했어요' : '화면에서 문제가 생겼어요'}
        actions={
          <VStack gap={2}>
            <Button label="다시 불러오기" variant="primary" size="lg" onClick={() => location.reload()} />
            <Button
              label="처음으로"
              variant="ghost"
              size="lg"
              onClick={() => {
                onHome?.();
                showHome();
              }}
            />
          </VStack>
        }
      />,
    );
  }
}
