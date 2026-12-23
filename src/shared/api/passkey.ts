// 패스키 등록 · 관리와 재확인(step-up) (백엔드 PasskeyController, StepUpController)
// 재확인 토큰과 credential 은 console · 분석 · 에러 리포트에 넣지 않는다.
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { ApiError, apiClient, unwrap, unwrapResult } from './client';

/** 민감한 요청에 재확인 토큰을 싣는 헤더 */
export const STEP_UP_HEADER = 'X-Step-Up-Token';

/** 재확인이 보호하는 동작 */
export type StepUpAction =
  | 'USER_WITHDRAW'
  | 'PAYMENT_METHOD_REGISTER'
  | 'PAYMENT_METHOD_DELETE'
  | 'PASSKEY_REGISTER'
  | 'PASSKEY_DELETE'
  | 'CHECKOUT_APPROVE'
  | 'BOOKING_CANCEL';

export interface Passkey {
  passkeyId: number;
  /** 등록 시각 (ISO 8601) */
  createdAt: string;
  /** 마지막으로 재확인에 쓴 시각. 아직 쓰지 않았으면 null */
  lastUsedAt: string | null;
  /** usb · nfc · ble · smart-card · hybrid · internal 의 부분집합. 모르면 빈 배열 */
  transports: string[];
  /** 다른 기기와 동기화되는 패스키인가 */
  backedUp: boolean;
}

/** 응답이 약속한 형식이 아닐 때 (필수 값이 빠졌을 때) */
function malformed(response: Response, body: unknown): ApiError {
  return new ApiError(response.status, body);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function parsePasskey(v: unknown): Passkey | null {
  if (!isRecord(v)) return null;
  const { passkeyId, createdAt, lastUsedAt, transports, backedUp } = v;
  if (typeof passkeyId !== 'number' || !Number.isInteger(passkeyId) || !isText(createdAt)) {
    return null;
  }
  if (lastUsedAt !== null && !isText(lastUsedAt)) return null;
  if (!Array.isArray(transports) || !transports.every((t) => typeof t === 'string')) return null;
  if (typeof backedUp !== 'boolean') return null;
  return { passkeyId, createdAt, lastUsedAt, transports: transports as string[], backedUp };
}

/** 브라우저에 넘길 옵션. 서버가 준 것을 고치지 않으므로 challenge 가 있는지만 본다 */
function publicKeyOf(result: unknown): Record<string, unknown> | null {
  if (!isRecord(result) || !isRecord(result.publicKey)) return null;
  return isText(result.publicKey.challenge) ? result.publicKey : null;
}

// 인증기 응답(interface)은 그대로 요청 본문 타입(색인 서명)에 넣을 수 없어 타입만 바꾼다. 값은 가공하지 않는다
const asBody = (credential: RegistrationResponseJSON | AuthenticationResponseJSON) =>
  credential as unknown as Record<string, unknown>;

/** 내 패스키 목록 (등록 순) */
export async function listPasskeys(): Promise<Passkey[]> {
  const res = await apiClient.GET('/passkeys');
  const result: unknown = unwrapResult(res);
  if (!isRecord(result) || !Array.isArray(result.passkeys)) throw malformed(res.response, res.data);
  const passkeys = result.passkeys.map(parsePasskey);
  if (passkeys.some((p) => p === null)) throw malformed(res.response, res.data);
  return passkeys as Passkey[];
}

/**
 * 패스키 등록 시작. 패스키가 이미 있으면 재확인 토큰(action PASSKEY_REGISTER)을 함께 보낸다.
 * 돌려준 값을 고치지 않고 createPasskey 에 넘긴다.
 */
export async function requestRegistrationOptions(
  stepUpToken?: string,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const res = await apiClient.POST(
    '/passkeys/registration/options',
    stepUpToken === undefined ? {} : { params: { header: { [STEP_UP_HEADER]: stepUpToken } } },
  );
  const publicKey = publicKeyOf(unwrapResult(res));
  if (!publicKey) throw malformed(res.response, res.data);
  return publicKey as unknown as PublicKeyCredentialCreationOptionsJSON;
}

/** 패스키 등록 완료. 인증기가 돌려준 값을 그대로 보낸다 */
export async function verifyRegistration(credential: RegistrationResponseJSON): Promise<Passkey> {
  const res = await apiClient.POST('/passkeys/registration/verify', {
    body: { credential: asBody(credential) },
  });
  const passkey = parsePasskey(unwrapResult(res));
  if (!passkey) throw malformed(res.response, res.data);
  return passkey;
}

/** 패스키 삭제. 재확인 토큰(action PASSKEY_DELETE, targetId 는 passkeyId)이 필요하다 */
export async function deletePasskey(passkeyId: number, stepUpToken: string): Promise<void> {
  const res = await apiClient.DELETE('/passkeys/{passkeyId}', {
    params: { path: { passkeyId }, header: { [STEP_UP_HEADER]: stepUpToken } },
  });
  // 이 응답에는 result 가 없다. 성공 여부만 본다
  const data = unwrap(res);
  if (data.isSuccess === false) throw new ApiError(res.response.status, data);
}

/** 재확인 시작. 돌려준 값을 고치지 않고 assertPasskey 에 넘긴다 */
export async function requestStepUpOptions(
  action: StepUpAction,
  targetId?: string,
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  const res = await apiClient.POST('/step-up/options', {
    body: targetId === undefined ? { action } : { action, targetId },
  });
  const publicKey = publicKeyOf(unwrapResult(res));
  if (!publicKey) throw malformed(res.response, res.data);
  return publicKey as unknown as PublicKeyCredentialRequestOptionsJSON;
}

/** 재확인 완료. 받은 토큰은 5분 동안 한 번만 쓸 수 있다 */
export async function verifyStepUp(
  credential: AuthenticationResponseJSON,
): Promise<{ stepUpToken: string; expiresIn: number }> {
  const res = await apiClient.POST('/step-up/verify', {
    body: { credential: asBody(credential) },
  });
  const result: unknown = unwrapResult(res);
  if (!isRecord(result) || !isText(result.stepUpToken) || typeof result.expiresIn !== 'number') {
    throw malformed(res.response, res.data);
  }
  return { stepUpToken: result.stepUpToken, expiresIn: result.expiresIn };
}
