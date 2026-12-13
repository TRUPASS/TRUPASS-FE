import { passkeyErrorMessage } from '@/features/passkey/messages';
import { ApiError } from '@/shared/api/client';

const INVALID = '입력한 내용이 올바르지 않습니다. 한도와 허용 항목, 유효기간을 확인해 주세요.';

// 백엔드 에러 코드(MandateErrorCode 등)별로 화면에 보여 줄 말. 다시 하려면 무엇을 해야 하는지도 적는다
const SIGNING_BY_CODE: Record<string, string> = {
  COMMON400: INVALID,
  COMMON400_1: INVALID,
  MANDATE400_1: '유효기간은 오늘부터 1년 이내로 정해 주세요.',
  MANDATE503_1: '지금은 결제 권한을 등록할 수 없습니다. 잠시 뒤 다시 시도해 주세요.',
  PAYMENT404_2: '선택한 카드를 찾을 수 없습니다. 다른 카드를 선택하거나 카드를 다시 등록해 주세요.',
};

/** 결제 권한 서명 준비(prepareMandateSigning)가 실패했을 때 화면에 보여 줄 문장 */
export function mandateSigningMessage(error: unknown): string {
  if (error instanceof ApiError) {
    // 성공 응답인데 내용을 읽지 못했다. 서버 문구("성공했습니다.")를 그대로 보여 주지 않는다
    if (error.status < 400) return '서명할 내용을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
    const known = error.code && SIGNING_BY_CODE[error.code];
    if (known) return known;
  }
  // 패스키 에러, 그 밖의 서버 에러, 연결 실패
  return passkeyErrorMessage(error);
}
