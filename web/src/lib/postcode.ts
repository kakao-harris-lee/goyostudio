import type { StudioAddress } from './types';

// 카카오 우편번호 서비스. 키 없이 쓰고, 좌표는 주지 않는다 (https://postcode.map.kakao.com/guide)
const SRC = 'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';

type Picked = Record<
  | 'zonecode'
  | 'address'
  | 'userSelectedType'
  | 'roadAddress'
  | 'jibunAddress'
  | 'buildingName'
  | 'sido'
  | 'sigungu'
  | 'bname'
  | 'bcode',
  string
>;
type Postcode = new (options: { oncomplete: (data: Picked) => void; width: string; height: string }) => {
  embed: (element: HTMLElement, options: { autoClose: boolean }) => void;
};

let loading: Promise<Postcode> | undefined;

const load = () =>
  (loading ??= new Promise<Postcode>((resolve, reject) => {
    const fail = () => {
      loading = undefined;
      script.remove();
      reject(new Error('주소 검색을 열지 못했어요. 잠시 후 다시 시도해 주세요.'));
    };
    const script = document.createElement('script');
    script.src = SRC;
    script.onload = () => {
      const found = (window as unknown as { kakao?: { Postcode?: Postcode } }).kakao?.Postcode;
      if (found) resolve(found);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  }));

export async function embedPostcode(
  element: HTMLElement,
  isClosed: () => boolean,
  onPick: (address: StudioAddress) => void,
) {
  const Postcode = await load();
  if (isClosed()) return;
  new Postcode({
    width: '100%',
    height: '100%',
    oncomplete: (d) =>
      onPick({
        zonecode: d.zonecode,
        // 고른 쪽 주소는 address에 항상 있고, 반대쪽은 하나로 정해질 때만 온다
        road: d.roadAddress || (d.userSelectedType === 'R' ? d.address : ''),
        jibun: d.jibunAddress || (d.userSelectedType === 'J' ? d.address : ''),
        building: d.buildingName.slice(0, 60),
        sido: d.sido,
        sigungu: d.sigungu,
        bname: d.bname,
        bcode: d.bcode,
        detail: '',
      }),
  }).embed(element, { autoClose: false });
}
