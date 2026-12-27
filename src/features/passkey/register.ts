// 패스키 등록의 두 단계. 한 번의 클릭에는 패스키 창을 하나만 띄운다 (Safari 는 두 번째 창을 막는다).
//  · 패스키가 없을 때: 클릭 한 번에 prepareRegistration(false) → completeRegistration (창은 생성 하나)
//  · 패스키가 있을 때: [패스키 추가] 클릭에 prepareRegistration(true) (본인 확인 창),
//    이어서 [새 패스키 만들기] 클릭에 completeRegistration (생성 창)
import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
import { ApiError } from '@/shared/api/client';
import { requestRegistrationOptions, verifyRegistration, type Passkey } from '@/shared/api/passkey';
import { StepUpError, obtainStepUpToken } from '@/shared/auth/stepUp';
import { PasskeyCeremonyError, createPasskey, isPasskeySupported } from '@/shared/lib/passkey';

/** 등록을 마치지 못한 이유 */
export type RegisterFailure =
  | 'unsupported' // 이 브라우저는 패스키를 쓸 수 없다
  | 'relogin' // 첫 패스키는 방금 로그인한 상태에서만 등록할 수 있다 (PASSKEY403_4)
  | 'cancelled' // 사용자가 패스키 창을 닫았다
  | 'already-registered' // 이 기기에는 이미 패스키가 있다 (PASSKEY409_1)
  | 'limit' // 10개까지만 등록할 수 있다 (PASSKEY409_2)
  | 'failed' // 확인하지 못했다. 처음부터 다시 해야 한다
  | 'unavailable' // 지금은 본인 확인을 쓸 수 없다 (PASSKEY503_1 · PASSKEY503_2)
  | 'old-cards' // 첫 패스키다. 결제사가 예전 카드를 지우지 못해 등록하지 않았다 (PAYMENT502_1 · PAYMENT504_1). 일부는 지워졌을 수 있다
  | 'no-passkey'; // 그사이 패스키가 모두 지워졌다. 목록을 다시 불러와 첫 등록으로 진행한다

export class PasskeyRegisterError extends Error {
  readonly reason: RegisterFailure;
  /** 바탕이 된 에러 (있으면) */
  override readonly cause?: unknown;

  constructor(reason: RegisterFailure, cause?: unknown) {
    super(`패스키를 등록하지 못했습니다 (${reason})`);
    this.name = 'PasskeyRegisterError';
    this.reason = reason;
    this.cause = cause;
  }
}

const BY_CODE: Record<string, RegisterFailure> = {
  PASSKEY403_4: 'relogin',
  PASSKEY409_2: 'limit',
  PASSKEY409_1: 'already-registered',
  PASSKEY503_1: 'unavailable',
  PASSKEY503_2: 'unavailable',
  PASSKEY403_2: 'failed',
  PASSKEY403_3: 'failed',
  PASSKEY400_1: 'failed',
  PASSKEY400_2: 'failed',
  PAYMENT502_1: 'old-cards',
  PAYMENT504_1: 'old-cards',
};

/** 등록 중에 난 에러를 이유로 바꾼다. 알 수 없는 에러는 그대로 돌려준다 */
function registerError(error: unknown): unknown {
  if (error instanceof PasskeyRegisterError) return error;
  if (error instanceof StepUpError) {
    // 추가 등록에는 삭제 승인 규칙이 없으므로 approver-too-new 는 나오지 않는다. 나오면 실패로 본다
    const reason = error.reason === 'approver-too-new' ? 'failed' : error.reason;
    return new PasskeyRegisterError(reason, error);
  }
  if (error instanceof PasskeyCeremonyError) return new PasskeyRegisterError(error.reason, error);
  if (error instanceof ApiError && error.code) {
    const reason = BY_CODE[error.code];
    if (reason) return new PasskeyRegisterError(reason, error);
  }
  return error;
}

/**
 * 등록 준비: 서버에서 생성 옵션을 받는다. 패스키가 이미 있으면(hasPasskey) 먼저 본인 확인 창을 띄운다.
 * 받은 옵션은 5분 동안 한 번만 쓸 수 있다.
 */
export async function prepareRegistration(
  hasPasskey: boolean,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  if (!isPasskeySupported()) throw new PasskeyRegisterError('unsupported');
  try {
    if (!hasPasskey) return await requestRegistrationOptions();
    const stepUpToken = await obtainStepUpToken('PASSKEY_REGISTER');
    return await requestRegistrationOptions(stepUpToken);
  } catch (error) {
    throw registerError(error);
  }
}

/** 등록 완료: 패스키 생성 창을 띄우고 결과를 서버에 보낸다 */
export async function completeRegistration(
  options: PublicKeyCredentialCreationOptionsJSON,
): Promise<Passkey> {
  try {
    return await verifyRegistration(await createPasskey(options));
  } catch (error) {
    throw registerError(error);
  }
}
