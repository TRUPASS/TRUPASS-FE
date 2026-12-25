// 결제 권한 (백엔드 MandateController)
// 서명 원문 · 서명 옵션 · 서명 결과는 console · 분석 · 에러 리포트에 넣지 않는다.
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';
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

export type MandateStatus = Schemas['MandateStatus'];

/** 등록한 결제 권한 */
export interface Mandate extends Omit<Schemas['Mandate'], 'revokedAt' | 'approvalMode'> {
  /** FE 가 모르는 승인 방식은 UNKNOWN 으로 둔다. 권한 전체를 읽지 못한 것으로 보지 않는다 */
  approvalMode: MandateApprovalMode | 'UNKNOWN';
  /** 폐기한 시각 (ISO 8601). 폐기하지 않았으면 null */
  revokedAt: string | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isAmount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const isItem = (v: unknown): v is AllowedItem =>
  v === 'FLIGHT' || v === 'STAY' || v === 'EXPERIENCE';
const isTermType = (v: unknown): v is MandateTermType =>
  v === 'SIX_MONTHS' || v === 'ONE_YEAR' || v === 'CUSTOM';
const isApprovalMode = (v: unknown): v is MandateApprovalMode =>
  v === 'PASSKEY_EVERY_PAYMENT' || v === 'AUTO_WITHIN_LIMIT' || v === 'AUTO_AFTER_NOTICE';
const isStatus = (v: unknown): v is MandateStatus =>
  v === 'ACTIVE' || v === 'EXPIRED' || v === 'REVOKED';
const isTime = (v: unknown): v is string => isText(v) && !Number.isNaN(Date.parse(v));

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
  // 모르는 승인 방식에는 서명하게 하지 않는다
  if (!isApprovalMode(approvalMode)) return null;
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
  if (!isTime(expiresAt)) return null;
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

function parseMandate(v: unknown): Mandate | null {
  if (!isRecord(v) || !isRecord(v.paymentMethod)) return null;
  const { mandateId, mandateNo, holderName, termType, approvalMode, status, signedAt } = v;
  const { perPaymentLimit, monthlyLimit, monthlyUsedAmount, validFrom, validUntil } = v;
  const { allowFlight, allowStay, allowExperience } = v;
  // 값이 없으면 null 로 온다. 키가 빠져 와도 없는 것으로 본다
  const { revokedAt = null } = v;
  const { paymentMethodId, cardCompany, cardLast4 } = v.paymentMethod;
  if (!isAmount(mandateId) || !isText(mandateNo) || !isText(holderName)) return null;
  if (!isAmount(paymentMethodId) || !isText(cardCompany) || !isText(cardLast4)) return null;
  if (!isAmount(perPaymentLimit) || !isAmount(monthlyLimit)) return null;
  if (monthlyUsedAmount !== 0 && !isAmount(monthlyUsedAmount)) return null;
  if (typeof allowFlight !== 'boolean' || typeof allowStay !== 'boolean') return null;
  if (typeof allowExperience !== 'boolean') return null;
  if (!isTermType(termType) || !isText(approvalMode) || !isStatus(status)) return null;
  if (!isCalendarDate(validFrom) || !isCalendarDate(validUntil) || !isTime(signedAt)) return null;
  if (revokedAt !== null && !isTime(revokedAt)) return null;
  return {
    mandateId,
    mandateNo,
    holderName,
    paymentMethod: { paymentMethodId, cardCompany, cardLast4 },
    perPaymentLimit,
    monthlyLimit,
    allowFlight,
    allowStay,
    allowExperience,
    termType,
    validFrom,
    validUntil,
    approvalMode: isApprovalMode(approvalMode) ? approvalMode : 'UNKNOWN',
    status,
    signedAt,
    revokedAt,
    monthlyUsedAmount,
  };
}

/**
 * 결제 권한 등록. 서명 준비가 준 signingRequestId 와 패스키 창이 돌려준 값을 그대로 보낸다.
 * 쓰던 결제 권한이 있으면 폐기되고 새 권한으로 바뀐다. 실패하면 같은 서명 요청은 다시 쓸 수 없다.
 */
export async function registerMandate(
  signingRequestId: string,
  credential: AuthenticationResponseJSON,
): Promise<Mandate> {
  const res = await apiClient.POST('/mandates', {
    body: { signingRequestId, credential: { ...credential } },
  });
  const mandate = parseMandate(unwrapResult(res));
  if (!mandate) throw new ApiError(res.response.status, res.data);
  return mandate;
}

/** 내 결제 권한 조회 결과를 읽는다. 등록됐다는데 권한이 없거나, 없다는데 권한이 있으면 약속한 형식이 아니다 */
function parseMyMandate(v: unknown): { mandate: Mandate | null } | null {
  if (!isRecord(v) || typeof v.registered !== 'boolean') return null;
  // 값이 없으면 null 로 온다. 키가 빠져 와도 없는 것으로 본다
  const { mandate = null } = v;
  if (!v.registered) return mandate === null ? { mandate: null } : null;
  const parsed = parseMandate(mandate);
  return parsed && parsed.status === 'ACTIVE' ? { mandate: parsed } : null;
}

/** 지금 유효한 내 결제 권한. 없으면(미등록 · 만료 · 폐기) null */
export async function getMyMandate(): Promise<Mandate | null> {
  const res = await apiClient.GET('/mandates/me');
  const read = parseMyMandate(unwrapResult(res));
  if (!read) throw new ApiError(res.response.status, res.data);
  return read.mandate;
}

/** 권한 증명서: 결제 권한에 서명한 원문과 서명에 쓴 패스키의 기기 이름이 더해진다. 서명 값은 오지 않는다 */
export interface MandateCertificate extends Mandate {
  /** 패스키에 기기 이름을 저장하지 않아 지금은 항상 null */
  passkeyDeviceName: string | null;
  /** 서명한 권한 내용 원문(정규화한 JSON). 서명 준비 응답의 signedPayload 와 같다 */
  signedPayload: string;
}

function parseCertificate(v: unknown): MandateCertificate | null {
  const mandate = parseMandate(v);
  if (!mandate || !isRecord(v)) return null;
  // 값이 없으면 null 로 온다. 키가 빠져 와도 없는 것으로 본다
  const { passkeyDeviceName = null, signedPayload } = v;
  if (passkeyDeviceName !== null && !isText(passkeyDeviceName)) return null;
  if (!isText(signedPayload)) return null;
  return { ...mandate, passkeyDeviceName, signedPayload };
}

/** 내 결제 권한 한 건의 권한 증명서. 폐기 · 만료된 권한도 조회 시점의 상태로 온다 */
export async function getMandateCertificate(mandateId: number): Promise<MandateCertificate> {
  const res = await apiClient.GET('/mandates/{mandateId}', { params: { path: { mandateId } } });
  const certificate = parseCertificate(unwrapResult(res));
  if (!certificate) throw new ApiError(res.response.status, res.data);
  return certificate;
}

/** 내 결제 권한을 폐기하고 폐기 시각을 받는다. 패스키 재확인은 필요 없다. 폐기하면 카드 연결도 풀린다 */
export async function revokeMandate(mandateId: number): Promise<{ revokedAt: string }> {
  const res = await apiClient.DELETE('/mandates/{mandateId}', { params: { path: { mandateId } } });
  const result: unknown = unwrapResult(res);
  const done =
    isRecord(result) &&
    result.mandateId === mandateId &&
    result.status === 'REVOKED' &&
    isTime(result.revokedAt);
  if (!done) throw new ApiError(res.response.status, res.data);
  return { revokedAt: result.revokedAt as string };
}
