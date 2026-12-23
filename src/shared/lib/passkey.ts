/**
 * 패스키(WebAuthn) 창을 띄우는 래퍼(@simplewebauthn/browser).
 * 서버가 준 옵션을 고치지 않고 넘기고, 인증기가 돌려준 값을 그대로 서버로 보낸다:
 * 패스키 등록(POST /passkeys/registration/verify), 재확인(POST /step-up/verify), 결제 권한 서명(POST /mandates).
 */
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/browser';

export function isPasskeySupported(): boolean {
  return browserSupportsWebAuthn();
}

// ── 패스키 등록 · 재확인 ─────────────────────────────────────────────────
// 브라우저의 WebAuthn 창을 띄운다. 서버가 준 옵션은 고치지 않고 넘기고, 인증기가 돌려준 값도 가공하지 않는다.
// 한 번의 사용자 동작(클릭)에는 창을 하나만 띄운다 (Safari 는 두 번째 창을 막는다).

/** 패스키 창이 끝나지 못한 이유 */
export type PasskeyCeremonyFailure =
  | 'unsupported' // 이 브라우저는 패스키를 쓸 수 없다
  | 'cancelled' // 사용자가 창을 닫았거나 시간이 지났다
  | 'already-registered' // 이 인증기에는 이미 이 계정의 패스키가 있다 (등록에서만)
  | 'failed';

export class PasskeyCeremonyError extends Error {
  readonly reason: PasskeyCeremonyFailure;

  constructor(reason: PasskeyCeremonyFailure) {
    super(`패스키 창을 마치지 못했습니다 (${reason})`);
    this.name = 'PasskeyCeremonyError';
    this.reason = reason;
  }
}

/** 브라우저 · 라이브러리가 던진 에러를 이유로 바꾼다. 이름(error.name)으로만 가른다 */
function ceremonyFailure(error: unknown): PasskeyCeremonyFailure {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'AbortError') return 'cancelled';
  if (name === 'InvalidStateError') return 'already-registered';
  return 'failed'; // SecurityError(RP ID 불일치) 등
}

/** 패스키를 새로 만든다 (등록). optionsJSON 은 서버가 준 publicKey 그대로다 */
export async function createPasskey(
  optionsJSON: PublicKeyCredentialCreationOptionsJSON,
): Promise<RegistrationResponseJSON> {
  if (!isPasskeySupported()) throw new PasskeyCeremonyError('unsupported');
  try {
    return await startRegistration({ optionsJSON });
  } catch (error) {
    throw new PasskeyCeremonyError(ceremonyFailure(error));
  }
}

/** 등록한 패스키로 본인을 확인한다 (재확인). optionsJSON 은 서버가 준 publicKey 그대로다 */
export async function assertPasskey(
  optionsJSON: PublicKeyCredentialRequestOptionsJSON,
): Promise<AuthenticationResponseJSON> {
  if (!isPasskeySupported()) throw new PasskeyCeremonyError('unsupported');
  try {
    return await startAuthentication({ optionsJSON });
  } catch (error) {
    const reason = ceremonyFailure(error);
    // 인증에서는 '이미 등록됨'이 없다
    throw new PasskeyCeremonyError(reason === 'already-registered' ? 'failed' : reason);
  }
}
