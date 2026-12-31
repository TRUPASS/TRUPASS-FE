import { Note } from '@/shared/ui/Status';

/**
 * 지금은 서버가 토스 테스트 키만 받고, 항공 · 숙소도 테스트 환경이다. 서버가 알려 주는 값이 아니라 화면에 고정해 둔 문장이다.
 * 실제 결제로 바꿀 때 이 파일을 지우고, 쓰던 네 곳(새 검색의 스위치 · 남은 시간 · 결제 권한 등록 · 조건부 자동 결제)에서 뺀다.
 */
const TEST_PAYMENT =
  '지금은 테스트 결제입니다. 카드에서 돈이 빠지지 않고 실제로 예약되지 않습니다.';

/** 자동 결제가 테스트 결제라는 안내 */
export function TestPaymentNote() {
  return <Note tone="b">{TEST_PAYMENT}</Note>;
}
