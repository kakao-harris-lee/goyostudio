import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack } from '@astryxdesign/core/HStack';
import { Link } from '@astryxdesign/core/Link';
import { List, ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { useToast } from '@astryxdesign/core/Toast';
import { VStack } from '@astryxdesign/core/VStack';
import { useErrorToast } from '../lib/useErrorToast';
import { StudentFrame } from '../student/StudentFrame';
import { OPERATOR, PRIVACY, TERMS } from './documents';

const SECTIONS = [
  {
    heading: '메일에 적어 주세요',
    items: [
      '스튜디오 이름이나 주소(goyostudio.kr/ 뒤에 붙는 코드)를 적어 주세요.',
      '어떤 화면에서 무엇을 하다가 생긴 일인지 적어 주세요.',
      '비밀번호, 건강 정보, 다른 사람의 정보는 적지 마세요.',
    ],
  },
  {
    heading: '운영자',
    items: [
      '비밀번호를 잊었거나, 로그인 이메일·휴대폰 번호를 바꾸거나, 스튜디오를 삭제하려면 개설할 때 적은 이메일과 휴대폰 번호를 함께 적어 주세요. 본인 확인을 거쳐 도와 드려요.',
    ],
  },
  {
    heading: '수강생',
    items: [
      '수업, 수강료, 환불, 출석 기록은 다니는 스튜디오에 먼저 문의해 주세요.',
      '스튜디오와 연락이 닿지 않거나 내 정보의 열람·정정·삭제를 요청하려면 이 메일로 알려 주세요.',
    ],
  },
  {
    heading: '답변',
    items: [
      '메일은 순서대로 확인해 답해 드려요. 개인정보에 관한 요청과 스튜디오 삭제는 받은 날부터 10일 안에 처리해요.',
      '보낸 메일의 주소와 내용은 본인 확인과 답변, 요청 처리에만 쓰고, 답변을 마친 날부터 1년 뒤에 지워요.',
    ],
  },
];

export function SupportPage() {
  const toast = useToast();
  const showError = useErrorToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(OPERATOR.contact);
      toast({ body: '이메일 주소를 복사했어요.' });
    } catch {
      showError('복사 권한을 확인해 주세요.');
    }
  };
  return (
    <StudentFrame mode="qr">
      <VStack gap={6}>
        <VStack gap={3}>
          <Heading level={1}>문의</Heading>
          <Text>{`고요 스튜디오는 ${OPERATOR.name}이 무료로 운영해요. 사용법은 운영자 화면의 「도움말」에 있고, 그 밖의 궁금한 점이나 오류, 요청은 이메일로 받아요.`}</Text>
        </VStack>
        <VStack gap={2}>
          <Text weight="semibold" wordBreak="break-all">
            {OPERATOR.contact}
          </Text>
          <HStack gap={2} wrap="wrap">
            <Button
              label="메일 쓰기"
              variant="primary"
              href={`mailto:${OPERATOR.contact}?subject=${encodeURIComponent('[고요 스튜디오] 문의')}`}
            />
            <Button label="주소 복사" onClick={copy} />
          </HStack>
        </VStack>
        {SECTIONS.map((section) => (
          <VStack key={section.heading} gap={2}>
            <Heading level={2}>{section.heading}</Heading>
            <List listStyle="disc" density="compact">
              {section.items.map((item) => (
                <ListItem key={item} label={<Text>{item}</Text>} />
              ))}
            </List>
          </VStack>
        ))}
        <VStack gap={2} align="center">
          <Link href="/terms">{TERMS.title}</Link>
          <Link href="/privacy">{PRIVACY.title}</Link>
          <Button label="처음으로" variant="ghost" onClick={() => location.assign('/')} />
        </VStack>
      </VStack>
    </StudentFrame>
  );
}
