import { Banner } from '@astryxdesign/core/Banner';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

// 처리방침 6절이 화면에서 알리겠다고 적었다. 화면 틀마다 AppShell의 banner 슬롯에 두고, 틀을 가리는 전체 화면 입력(Wizard)에도 둔다
export const insecureBanner =
  location.protocol === 'http:' && !LOCAL_HOSTS.includes(location.hostname) ? (
    <Banner
      container="section"
      status="warning"
      title="아직 암호화 연결(HTTPS)을 준비하고 있어요. 준비가 끝날 때까지 비밀번호와 실제 개인정보를 넣지 마세요."
    />
  ) : undefined;
