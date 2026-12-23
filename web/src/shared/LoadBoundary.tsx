import { Button } from '@astryxdesign/core/Button';
import { Center } from '@astryxdesign/core/Center';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Component, Suspense, type ReactNode } from 'react';

export const loading = (
  <Center>
    <Spinner />
  </Center>
);

type Props = { children: ReactNode; frame?: (failure: ReactNode) => ReactNode };

// lazy chunk를 받지 못한 오류는 잡지 않으면 화면 전체가 비고, React는 오류 경계를 클래스로만 만들 수 있다
export class LoadBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, frame = (failure) => failure } = this.props;
    if (!this.state.failed) return <Suspense fallback={loading}>{children}</Suspense>;
    return frame(
      <EmptyState
        title="화면을 불러오지 못했어요"
        actions={<Button label="다시 불러오기" variant="primary" size="lg" onClick={() => location.reload()} />}
      />,
    );
  }
}
