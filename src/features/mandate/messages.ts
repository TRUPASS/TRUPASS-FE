import { passkeyErrorMessage, passkeyReasonMessage } from '@/features/passkey/messages';
import { ApiError } from '@/shared/api/client';
import { PasskeyCeremonyError } from '@/shared/lib/passkey';
import { MandateRegisterError } from './register';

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

const SIGN_AGAIN = '서명할 내용을 확인하고 다시 서명해 주세요.';

// 등록이 거절됐을 때 보여 줄 말. 거절된 서명 요청은 다시 쓸 수 없으므로 서명할 내용 확인부터 다시 하게 한다
const REGISTER_BY_CODE: Record<string, string> = {
  COMMON400: `서명을 보내지 못했습니다. ${SIGN_AGAIN}`,
  COMMON400_1: `서명을 보내지 못했습니다. ${SIGN_AGAIN}`,
  MANDATE400_1: '유효기간이 이미 지났습니다. 유효기간을 다시 정해 주세요.',
  MANDATE400_2: `서명을 확인하지 못했습니다. ${SIGN_AGAIN}`,
  MANDATE410_1: `서명할 수 있는 시간이 지났습니다. ${SIGN_AGAIN}`,
  MANDATE500_1:
    '서명 기록을 보관하지 못해 결제 권한을 등록하지 않았습니다. 잠시 뒤 다시 시도해 주세요.',
  MANDATE503_1: SIGNING_BY_CODE.MANDATE503_1 as string,
  PAYMENT404_2: SIGNING_BY_CODE.PAYMENT404_2 as string,
};

/** 등록 요청은 보냈지만 결과를 받지 못했을 때. 등록됐을 수도 있다 (다시 등록하면 새 권한이 이전 권한을 대신한다) */
const UNKNOWN_RESULT =
  '결제 권한이 등록됐는지 확인하지 못했습니다. 다시 등록해 주세요. 이미 등록됐다면 새 권한으로 바뀝니다.';

/** 결제 권한 등록(signMandate)이 실패했을 때 화면에 보여 줄 문장 */
export function mandateRegisterMessage(error: unknown): string {
  if (!(error instanceof MandateRegisterError)) return passkeyErrorMessage(error);
  const { sent, cause } = error;
  // 등록 요청까지 가지 못했다: 패스키 창이 끝나지 못한 이유를 보여 준다
  if (!sent) {
    const reason = cause instanceof PasskeyCeremonyError ? cause.reason : 'failed';
    // 창을 닫았을 때만 같은 증명서에 다시 서명한다. 그 밖에는 서명할 내용 확인부터 다시 한다
    return reason === 'failed'
      ? `패스키를 확인하지 못했습니다. ${SIGN_AGAIN}`
      : passkeyReasonMessage(reason);
  }
  // 응답이 오지 않았거나, 성공 응답인데 결제 권한을 읽지 못했다
  if (!(cause instanceof ApiError) || cause.status < 400) return UNKNOWN_RESULT;
  return (
    (cause.code && REGISTER_BY_CODE[cause.code]) ||
    cause.serverMessage ||
    `결제 권한을 등록하지 못했습니다 (오류 ${cause.status}). 잠시 뒤 다시 시도해 주세요.`
  );
}

const CERTIFICATE_FAILED = '권한 증명서를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.';

/** 권한 증명서 조회(getMandateCertificate)가 실패했을 때 화면에 보여 줄 문장 */
export function mandateCertificateMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'MANDATE404_1') {
    return '결제 권한을 찾을 수 없습니다. 결제 권한을 다시 확인해 주세요.';
  }
  // 성공 응답인데 내용을 읽지 못했거나, 그 밖의 서버 에러 · 연결 실패
  return CERTIFICATE_FAILED;
}

const REVOKE_BY_CODE: Record<string, string> = {
  MANDATE404_1: '결제 권한을 찾을 수 없습니다. 결제 권한을 다시 확인해 주세요.',
  MANDATE409_1: '이미 폐기되거나 만료된 결제 권한입니다.',
};

/** 폐기 요청은 보냈지만 결과를 받지 못했을 때. 결제 권한이 폐기됐을 수도 있다 */
const UNKNOWN_REVOCATION =
  '결제 권한이 폐기됐는지 확인하지 못했습니다. 결제 권한을 확인하고, 남아 있으면 다시 폐기해 주세요.';

/** 결제 권한 폐기(revokeMandate)가 실패했을 때 화면에 보여 줄 문장 */
export function mandateRevokeMessage(error: unknown): string {
  // 응답이 오지 않았거나, 성공 응답인데 내용을 읽지 못했다
  if (!(error instanceof ApiError) || error.status < 400) return UNKNOWN_REVOCATION;
  return (
    (error.code && REVOKE_BY_CODE[error.code]) ||
    error.serverMessage ||
    `결제 권한을 폐기하지 못했습니다 (오류 ${error.status}). 잠시 뒤 다시 시도해 주세요.`
  );
}
