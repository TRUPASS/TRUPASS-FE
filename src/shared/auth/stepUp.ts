// 재확인(step-up): 민감한 요청 직전에 패스키로 본인을 다시 확인하고, 받은 토큰을 그 요청에 한 번 싣는다.
// 토큰은 메모리에서만 다루고 저장하거나 다시 쓰지 않는다. 401(access token 만료)은 authFetch 가 헤더째 다시 보낸다.
import { ApiError } from '@/shared/api/client';
import { requestStepUpOptions, verifyStepUp, type StepUpAction } from '@/shared/api/passkey';
import { PasskeyCeremonyError, assertPasskey, isPasskeySupported } from '@/shared/lib/passkey';

/** 재확인을 마치지 못한 이유 */
export type StepUpFailure =
  | 'unsupported' // 이 브라우저는 패스키를 쓸 수 없다
  | 'no-passkey' // 등록된 패스키가 없다 (PASSKEY403_1)
  | 'cancelled' // 사용자가 패스키 창을 닫았다
  | 'failed' // 확인하지 못했다. 처음부터 다시 해야 한다
  | 'unavailable' // 지금은 본인 확인을 쓸 수 없다 (PASSKEY503_1 · PASSKEY503_2)
  | 'approver-too-new'; // 최근에 등록한 패스키로는 이 삭제를 승인할 수 없다 (PASSKEY403_5)

export class StepUpError extends Error {
  readonly reason: StepUpFailure;
  /** 바탕이 된 에러 (있으면) */
  override readonly cause?: unknown;

  constructor(reason: StepUpFailure, cause?: unknown) {
    super(`본인 확인을 마치지 못했습니다 (${reason})`);
    this.name = 'StepUpError';
    this.reason = reason;
    this.cause = cause;
  }
}

const codeOf = (error: unknown) => (error instanceof ApiError ? error.code : undefined);
const isUnavailable = (code: string | undefined) =>
  code === 'PASSKEY503_1' || code === 'PASSKEY503_2';

/**
 * 패스키로 본인을 확인하고 재확인 토큰을 받는다. 패스키 창을 하나 띄우므로 사용자 동작(클릭) 안에서 부른다.
 * 실패는 StepUpError 로 던진다. 그 밖의 서버 에러(예: PASSKEY404_1)는 ApiError 그대로 던진다.
 */
export async function obtainStepUpToken(
  action: StepUpAction,
  targetId?: string | number,
): Promise<string> {
  if (!isPasskeySupported()) throw new StepUpError('unsupported');

  let options;
  try {
    options = await requestStepUpOptions(
      action,
      targetId === undefined ? undefined : String(targetId),
    );
  } catch (error) {
    const code = codeOf(error);
    if (code === 'PASSKEY403_1') throw new StepUpError('no-passkey', error);
    if (isUnavailable(code)) throw new StepUpError('unavailable', error);
    throw error;
  }

  let credential;
  try {
    credential = await assertPasskey(options);
  } catch (error) {
    const cancelled = error instanceof PasskeyCeremonyError && error.reason === 'cancelled';
    throw new StepUpError(cancelled ? 'cancelled' : 'failed', error);
  }

  try {
    return (await verifyStepUp(credential)).stepUpToken;
  } catch (error) {
    const code = codeOf(error);
    if (code === 'PASSKEY400_1' || code === 'PASSKEY400_2') throw new StepUpError('failed', error);
    if (code === 'PASSKEY403_5') throw new StepUpError('approver-too-new', error);
    if (isUnavailable(code)) throw new StepUpError('unavailable', error);
    throw error;
  }
}

/**
 * 재확인을 받고 그 토큰으로 민감한 요청(send)을 한 번 보낸다.
 * 토큰이 거절돼도 자동으로 다시 하지 않는다 (패스키 창을 사용자 동작 없이 다시 띄우지 않는다).
 * send 의 그 밖의 에러(PASSKEY403_6 포함)는 그대로 다시 던진다.
 */
export async function withStepUp<T>(
  action: StepUpAction,
  targetId: string | number | undefined,
  send: (stepUpToken: string) => Promise<T>,
): Promise<T> {
  const stepUpToken = await obtainStepUpToken(action, targetId);
  try {
    return await send(stepUpToken);
  } catch (error) {
    const code = codeOf(error);
    if (code === 'PASSKEY403_1') throw new StepUpError('no-passkey', error);
    if (code === 'PASSKEY403_2' || code === 'PASSKEY403_3') throw new StepUpError('failed', error);
    if (isUnavailable(code)) throw new StepUpError('unavailable', error);
    throw error;
  }
}
