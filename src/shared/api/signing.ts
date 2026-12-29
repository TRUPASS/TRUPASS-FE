// 조건 전체에 패스키로 서명받는 API 의 공통 모양. 서버가 확정한 조건(terms)과 패스키 옵션이 온다.
// 서명 원문 · 서명 옵션 · 서명 결과는 console · 분석 · 에러 리포트에 넣지 않는다.
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { isRecord, isText, isTime, Malformed, need, record } from './read';

/** 서명 준비 결과. 5분 동안 한 번만 쓸 수 있다 */
export interface TermsSigning<T> {
  /** 서명과 함께 보낸다 */
  signingRequestId: string;
  /** 서버가 확정한 조건. 화면에는 입력한 값 대신 이 값을 보여 준다 */
  terms: T;
  /** 고치지 않고 assertPasskey 에 넘긴다 */
  publicKey: PublicKeyCredentialRequestOptionsJSON;
  /** 만료 시각 (ISO 8601) */
  expiresAt: string;
}

/** 서명 준비 응답을 읽는다. 조건을 하나라도 읽지 못하면 서명하게 하지 않는다 */
export function readSigning<T>(
  raw: unknown,
  readTerms: (v: Record<string, unknown>) => T,
): TermsSigning<T> {
  const v = record(raw);
  // 서버가 준 옵션을 고치지 않으므로 challenge 가 있는지만 본다
  if (!isRecord(v.publicKey) || !isText(v.publicKey.challenge)) throw new Malformed();
  return {
    signingRequestId: need(v.signingRequestId, isText),
    terms: readTerms(record(v.terms)),
    publicKey: v.publicKey as unknown as PublicKeyCredentialRequestOptionsJSON,
    expiresAt: need(v.expiresAt, isTime),
  };
}
