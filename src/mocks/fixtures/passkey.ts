// Mock 패스키 · 재확인(step-up)에 쓰는 값과 응답 모양. 백엔드(PasskeyController · StepUpController)와 같은 형식으로 돌려준다.
// 서명은 검증하지 않는다: 인증기 응답의 clientDataJSON 에서 challenge 와 type 만 본다.
import type { MockPasskey, MockUser } from '../db';

/** 패스키 초기화: 요청하고 기다리는 시간 (백엔드의 로컬 설정과 같은 1분. 운영은 72시간) · 끝내야 하는 기간 · 하루에 요청할 수 있는 수 */
export const RESET_WAIT_MS = 60_000;
export const RESET_WINDOW_MS = 7 * 86_400_000;
export const RESETS_PER_DAY = 3;
/** 화면 주소에 ?mockScenario=resetClosed 를 붙이면 초기화를 열지 않은 서버처럼 답한다 */
export const RESET_CLOSED = 'resetClosed';

/** challenge · 재확인 토큰의 수명(초) */
export const CHALLENGE_TTL_S = 5 * 60;
export const STEP_UP_TTL_S = 5 * 60;
/** 한 사람이 등록할 수 있는 패스키 수 */
export const PASSKEY_LIMIT = 10;
/** 등록한 지 이만큼 지난 패스키는 어떤 패스키의 삭제든 승인할 수 있다 */
export const APPROVER_AGE_MS = 72 * 60 * 60 * 1000;
/** 재확인 토큰의 형식 (32바이트의 패딩 없는 base64url) */
export const STEP_UP_TOKEN = /^[A-Za-z0-9_-]{43}$/;
/** 재확인이 보호하는 동작. 뒤의 값은 targetId 가 있어야 하는가 */
export const STEP_UP_ACTIONS: Record<string, boolean> = {
  USER_WITHDRAW: false,
  PAYMENT_METHOD_REGISTER: false,
  PAYMENT_METHOD_DELETE: true,
  PASSKEY_REGISTER: false,
  PASSKEY_DELETE: true,
  CHECKOUT_APPROVE: true,
  BOOKING_CANCEL: true,
};
/** targetId 의 형식 (id 의 십진 표기) */
export const TARGET_ID = /^[1-9][0-9]{0,18}$/;

// 백엔드 PasskeyErrorCode 와 같은 상태 · 문구
const ERRORS = {
  PASSKEY400_1: [400, '확인 시간이 지났습니다. 다시 시도해 주세요.'],
  PASSKEY400_2: [400, '패스키를 확인하지 못했습니다.'],
  PASSKEY403_1: [403, '등록된 패스키가 없습니다. 패스키를 먼저 등록해 주세요.'],
  PASSKEY403_2: [403, '본인 확인이 필요합니다.'],
  PASSKEY403_3: [403, '본인 확인이 만료되었거나 유효하지 않습니다.'],
  PASSKEY403_4: [403, '보안을 위해 다시 로그인한 뒤 패스키를 등록해 주세요.'],
  PASSKEY403_5: [
    403,
    '최근에 등록한 패스키로는 다른 패스키를 삭제할 수 없습니다. 먼저 등록한 패스키로 확인해 주세요.',
  ],
  PASSKEY403_6: [403, '보안을 위해 다시 로그인한 뒤 진행해 주세요.'],
  PASSKEY403_7: [403, '보안을 위해 다시 로그인한 뒤 패스키를 초기화해 주세요.'],
  PASSKEY404_1: [404, '패스키를 찾을 수 없습니다.'],
  PASSKEY404_2: [404, '진행 중인 패스키 초기화 요청이 없습니다. 다시 요청해 주세요.'],
  PASSKEY409_1: [409, '이미 등록된 패스키입니다.'],
  PASSKEY409_2: [409, '패스키는 10개까지 등록할 수 있습니다.'],
  PASSKEY409_3: [409, '아직 패스키를 초기화할 수 없습니다. 안내한 시각 뒤에 다시 시도해 주세요.'],
  PASSKEY429_1: [429, '초기화 요청이 많습니다. 하루 뒤에 다시 시도해 주세요.'],
  PASSKEY503_1: [503, '지금은 본인 확인을 할 수 없습니다. 잠시 뒤 다시 시도해 주세요.'],
  PASSKEY503_2: [503, '지금은 본인 확인 기능을 사용할 수 없습니다.'],
  PASSKEY503_3: [503, '지금은 패스키 초기화를 할 수 없습니다.'],
  PASSKEY503_4: [503, '안내 메일을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.'],
} as const satisfies Record<string, readonly [number, string]>;

export type PasskeyErrorCode = keyof typeof ERRORS;

/** 에러 코드의 HTTP 상태와 문구 */
export function passkeyError(code: PasskeyErrorCode): { status: number; message: string } {
  const [status, message] = ERRORS[code];
  return { status, message };
}

/** 바이트를 패딩 없는 base64url 로 적는다 (WebAuthn JSON 의 이진 값 표기) */
export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** 패딩 없는 base64url 을 바이트로 푼다. 형식이 틀리면 null */
export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  try {
    const padded =
      text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
    return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** 무작위 바이트를 base64url 로 (32바이트면 43자) */
export function randomBase64Url(byteLength = 32): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** 이 페이지의 RP ID. 패스키는 이 도메인에 묶인다 */
export const rpId = () => (typeof location !== 'undefined' && location.hostname) || 'localhost';

const descriptor = (passkey: MockPasskey) => ({
  type: 'public-key',
  id: passkey.credentialId,
  transports: passkey.transports,
});

/** 목록 · 등록 응답의 패스키 한 건 */
export function passkeyView(passkey: MockPasskey) {
  return {
    passkeyId: passkey.passkeyId,
    createdAt: passkey.createdAt,
    lastUsedAt: passkey.lastUsedAt,
    transports: passkey.transports,
    backedUp: passkey.backedUp,
  };
}

/** 등록 옵션 (PublicKeyCredentialCreationOptionsJSON). 이미 등록한 패스키는 excludeCredentials 에 넣는다 */
export function registrationOptions(user: MockUser, challenge: string, mine: MockPasskey[]) {
  return {
    rp: { id: rpId(), name: 'Trupass' },
    user: {
      id: toBase64Url(new TextEncoder().encode(`mock-user-${user.userId}`)),
      name: user.email,
      displayName: user.name,
    },
    challenge,
    pubKeyCredParams: [
      { type: 'public-key', alg: -7 },
      { type: 'public-key', alg: -257 },
    ],
    timeout: 60000,
    excludeCredentials: mine.map(descriptor),
    authenticatorSelection: {
      residentKey: 'preferred',
      requireResidentKey: false,
      userVerification: 'required',
    },
    attestation: 'none',
  };
}

/** 재확인 옵션 (PublicKeyCredentialRequestOptionsJSON). allow 는 이번 확인에 쓸 수 있는 패스키들 */
export function assertionOptions(challenge: string, allow: MockPasskey[]) {
  return {
    challenge,
    timeout: 60000,
    rpId: rpId(),
    allowCredentials: allow.map(descriptor),
    userVerification: 'required',
  };
}

/**
 * 이 패스키(approver)로 그 패스키(target)의 삭제를 승인할 수 있는가.
 * 삭제 대상 자신이거나, 대상보다 먼저 등록됐거나, 등록한 지 72시간이 지났어야 한다
 * (계정을 훔친 사람이 방금 등록한 패스키로 주인의 패스키를 지우지 못하게 한다).
 */
export function canApproveDelete(approver: MockPasskey, target: MockPasskey, now = Date.now()) {
  if (approver.passkeyId <= target.passkeyId) return true;
  return now - Date.parse(approver.createdAt) >= APPROVER_AGE_MS;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/**
 * 인증기 응답이 Mock 이 읽을 수 있는 모양인가 (id 와 response.clientDataJSON 이 빈 값이 아닌 문자열).
 * 백엔드(CredentialJson)처럼 challenge 를 꺼내기 전에 본다: 모양이 틀린 요청은 challenge 를 소모하지 않는다.
 * clientDataJSON 을 풀어 보는 일은 challenge 를 꺼낸 뒤 readCredential 이 한다.
 */
export function credentialShaped(credential: unknown): boolean {
  return (
    isRecord(credential) &&
    isText(credential.id) &&
    isRecord(credential.response) &&
    isText(credential.response.clientDataJSON)
  );
}

/** 인증기 응답에서 Mock 이 보는 값만 꺼낸다. 꼭 있어야 할 값이 없거나 문자열이 아니면 null */
export function readCredential(credential: unknown): {
  id: string;
  /** clientDataJSON 의 type ('webauthn.create' · 'webauthn.get') */
  type: string;
  challenge: string;
  transports: string[];
  backedUp: boolean;
} | null {
  if (!isRecord(credential) || !isText(credential.id) || !isRecord(credential.response)) {
    return null;
  }
  const { clientDataJSON, transports, authenticatorData } = credential.response;
  if (!isText(clientDataJSON)) return null;
  const bytes = fromBase64Url(clientDataJSON);
  if (!bytes) return null;
  let client: unknown;
  try {
    client = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
  if (!isRecord(client) || !isText(client.type) || !isText(client.challenge)) return null;
  // 인증기 데이터의 33번째 바이트가 flags 다. 0x10(BS)이면 다른 기기와 동기화된 패스키다
  const flags = isText(authenticatorData) ? fromBase64Url(authenticatorData)?.[32] : undefined;
  return {
    id: credential.id,
    type: client.type,
    challenge: client.challenge,
    transports: Array.isArray(transports)
      ? transports.filter((t): t is string => typeof t === 'string')
      : [],
    backedUp: flags !== undefined && (flags & 0x10) !== 0,
  };
}
