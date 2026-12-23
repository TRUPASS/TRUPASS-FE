// 결제 권한 등록: 서버가 만든 권한 증명서에 패스키로 서명하고, 그 결과로 결제 권한을 등록한다.
import { registerMandate, type Mandate, type MandateSigning } from '@/shared/api/mandate';
import { assertPasskey, PasskeyCeremonyError } from '@/shared/lib/passkey';

/** 결제 권한을 등록하지 못했다 */
export class MandateRegisterError extends Error {
  /**
   * 등록 요청을 보냈다. 서명 요청은 한 번만 쓸 수 있으므로 서명할 내용 확인부터 다시 해야 한다.
   * false 면 패스키 창에서 멈췄다. 사용자가 창을 닫았으면(canSignAgain) 같은 증명서에 다시 서명할 수 있다.
   */
  readonly sent: boolean;
  /** 바탕이 된 에러 */
  override readonly cause: unknown;

  constructor(sent: boolean, cause: unknown) {
    super('결제 권한을 등록하지 못했습니다');
    this.name = 'MandateRegisterError';
    this.sent = sent;
    this.cause = cause;
  }

  /** 같은 증명서에 다시 서명할 수 있다: 등록 요청을 보내지 않았고, 사용자가 패스키 창을 닫았다 */
  get canSignAgain(): boolean {
    return (
      !this.sent && this.cause instanceof PasskeyCeremonyError && this.cause.reason === 'cancelled'
    );
  }
}

/**
 * 패스키로 서명하고 결제 권한을 등록한다. 패스키 창을 하나 띄우므로 사용자 동작(클릭) 안에서 부른다.
 * 실패는 모두 MandateRegisterError 로 던진다.
 */
export async function signMandate({
  signingRequestId,
  publicKey,
}: Pick<MandateSigning, 'signingRequestId' | 'publicKey'>): Promise<Mandate> {
  let sent = false;
  try {
    const credential = await assertPasskey(publicKey);
    sent = true;
    return await registerMandate(signingRequestId, credential);
  } catch (error) {
    throw new MandateRegisterError(sent, error);
  }
}
