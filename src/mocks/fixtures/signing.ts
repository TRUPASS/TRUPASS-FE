// 조건 전체에 패스키로 서명받는 Mock 규칙 (백엔드 TermsSigner · SignedPayload). 자동 결제를 켤 때 쓴다.
import type { MockPasskey, MockTermsSigning } from '../db';
import { challengeOf, SIGNING_TTL_S } from './mandate';
import { assertionOptions, credentialShaped, randomBase64Url, readCredential } from './passkey';

/** 서명 원문: 키를 알파벳 순으로 적은 공백 없는 JSON */
const payloadOf = (fields: Record<string, unknown>) =>
  JSON.stringify(Object.fromEntries(Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : 1))));

/** 서명 요청을 만든다. prefix 는 요청 번호의 앞글자, type 은 원문의 종류다 */
export async function newTermsSigning<T extends object>(
  { prefix, type }: { prefix: string; type: string },
  userId: number,
  terms: T,
  now: number,
): Promise<MockTermsSigning<T>> {
  const signingRequestId = `${prefix}${randomBase64Url(16)}`;
  const signedPayload = payloadOf({
    type,
    signingRequestId,
    userId,
    issuedAt: new Date(now).toISOString(),
    personalInfoAgreed: true,
    ...terms,
  });
  return {
    signingRequestId,
    terms,
    signedPayload,
    challenge: await challengeOf(signedPayload),
    expiresAt: now + SIGNING_TTL_S * 1000,
  };
}

/** 서명 준비 API 가 주는 모양 */
export const termsSigningView = <T>(signing: MockTermsSigning<T>, mine: MockPasskey[]) => ({
  signingRequestId: signing.signingRequestId,
  terms: signing.terms,
  signedPayload: signing.signedPayload,
  publicKey: assertionOptions(signing.challenge, mine),
  expiresAt: new Date(signing.expiresAt).toISOString(),
});

/**
 * 서명을 확인하고 서명한 조건을 준다. 형식이 틀린 요청으로는 서명 요청을 쓰지 않고(take 를 부르지 않고),
 * 한 번 꺼낸 서명 요청은 뒤의 검사에서 걸려도 다시 쓸 수 없다.
 */
export function signedTerms<T>(
  { signingRequestId, credential }: { signingRequestId: string; credential: unknown },
  take: () => MockTermsSigning<T> | undefined,
  ownPasskey: (credentialId: string) => boolean,
  now: number,
): T | 'AUTOPAY400_1' | 'AUTOPAY410_1' {
  if (!credentialShaped(credential)) return 'AUTOPAY400_1';
  const signing = take();
  if (signing?.signingRequestId !== signingRequestId || signing.expiresAt <= now) {
    return 'AUTOPAY410_1';
  }
  const read = readCredential(credential);
  const signed = read?.type === 'webauthn.get' && read.challenge === signing.challenge;
  return signed && ownPasskey(read.id) ? signing.terms : 'AUTOPAY400_1';
}
