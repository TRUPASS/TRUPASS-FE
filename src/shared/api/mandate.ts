// 결제 권한 (백엔드 MandateController)
// 서명 원문과 서명 옵션은 console · 분석 · 에러 리포트에 넣지 않는다.
import type { PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { isCalendarDate } from '@/shared/lib/seoulDate';
import { ApiError, apiClient, unwrapResult, type Schemas } from './client';

/** 서명할 결제 권한의 조건. validUntil 은 termType 이 CUSTOM 일 때만 넣는다 */
export type MandateTerms = Schemas['MandateSigningBody'];
export type MandateTermType = Schemas['MandateTermType'];
export type MandateApprovalMode = Schemas['MandateApprovalMode'];

/** 권한 증명서. 서버가 정한 값이라 화면에는 입력한 값 대신 이 값을 보여 준다 */
export type MandateDocument = Schemas['MandateDocument'];
export type AllowedItem = MandateDocument['allowedItems'][number];

/** 서명 준비 결과. 5분 동안 한 번만 쓸 수 있다 */
export interface MandateSigning {
  /** 결제 권한을 등록할 때 서명과 함께 보낸다 */
  signingRequestId: string;
  document: MandateDocument;
  /** 서명 원문(JSON). 서명할 값(challenge)은 이 원문의 SHA-256 이다 */
  signedPayload: string;
  /** 고치지 않고 assertPasskey 에 넘긴다 */
  publicKey: PublicKeyCredentialRequestOptionsJSON;
  /** 만료 시각 (ISO 8601) */
  expiresAt: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isAmount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const isItem = (v: unknown): v is AllowedItem =>
  v === 'FLIGHT' || v === 'STAY' || v === 'EXPERIENCE';

function parseDocument(v: unknown): MandateDocument | null {
  if (!isRecord(v)) return null;
  const { holderName, email, cardCompany, cardLast4, approvalMode } = v;
  const { perPaymentLimit, monthlyLimit, allowedItems, validFrom, validUntil } = v;
  if (!isText(holderName) || !isText(email) || !isText(cardCompany) || !isText(cardLast4)) {
    return null;
  }
  if (!isAmount(perPaymentLimit) || !isAmount(monthlyLimit)) return null;
  if (!Array.isArray(allowedItems) || !allowedItems.length || !allowedItems.every(isItem)) {
    return null;
  }
  if (!isCalendarDate(validFrom) || !isCalendarDate(validUntil)) return null;
  if (approvalMode !== 'PASSKEY_EVERY_PAYMENT' && approvalMode !== 'AUTO_WITHIN_LIMIT') return null;
  return {
    holderName,
    email,
    cardCompany,
    cardLast4,
    perPaymentLimit,
    monthlyLimit,
    allowedItems,
    validFrom,
    validUntil,
    approvalMode,
  };
}

function parseSigning(v: unknown): MandateSigning | null {
  if (!isRecord(v)) return null;
  const { signingRequestId, signedPayload, publicKey, expiresAt } = v;
  const document = parseDocument(v.document);
  if (!document || !isText(signingRequestId) || !isText(signedPayload)) return null;
  if (!isText(expiresAt) || Number.isNaN(Date.parse(expiresAt))) return null;
  // 서버가 준 옵션을 고치지 않으므로 challenge 가 있는지만 본다
  if (!isRecord(publicKey) || !isText(publicKey.challenge)) return null;
  return {
    signingRequestId,
    document,
    signedPayload,
    publicKey: publicKey as unknown as PublicKeyCredentialRequestOptionsJSON,
    expiresAt,
  };
}

/**
 * 결제 권한 서명 준비. 이 조건으로 만든 권한 증명서와 패스키 서명 옵션을 받는다. 결제 권한은 아직 저장되지 않는다.
 * 다시 부르면 먼저 받은 서명 준비 결과는 쓸 수 없게 된다.
 */
export async function prepareMandateSigning(terms: MandateTerms): Promise<MandateSigning> {
  const res = await apiClient.POST('/mandates/signing-options', { body: terms });
  const signing = parseSigning(unwrapResult(res));
  if (!signing) throw new ApiError(res.response.status, res.data);
  return signing;
}
