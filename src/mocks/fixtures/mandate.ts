// Mock 결제 권한의 입력 규칙과 응답 모양. 백엔드(MandateController · MandateSigningService)와 같은 형식으로 돌려준다.
import type { Schemas } from '@/shared/api/client';
import type { MockPaymentMethod, MockUser } from '../db';
import { randomBase64Url, toBase64Url } from './passkey';

type SigningBody = Schemas['MandateSigningBody'];
type MandateDocument = Schemas['MandateDocument'];

/** 서명 요청의 수명(초). 백엔드는 패스키 challenge 와 같은 값을 쓴다 */
export const SIGNING_TTL_S = 5 * 60;

/** 결제 권한 에러의 상태와 문구 (백엔드 MandateErrorCode 와 같다) */
export const MANDATE_ERRORS = {
  MANDATE400_1: { status: 400, message: '유효기간은 오늘부터 1년 이내로 정해 주세요.' },
} as const;
export type MandateErrorCode = keyof typeof MANDATE_ERRORS;

const TERM_TYPES: readonly unknown[] = ['SIX_MONTHS', 'ONE_YEAR', 'CUSTOM'];
const APPROVAL_MODES: readonly unknown[] = ['PASSKEY_EVERY_PAYMENT', 'AUTO_WITHIN_LIMIT'];
const ITEM_FIELDS = ['allowFlight', 'allowStay', 'allowExperience'] as const;
const AMOUNT_FIELDS = ['perPaymentLimit', 'monthlyLimit'] as const;
const REQUIRED = [
  'paymentMethodId',
  ...AMOUNT_FIELDS,
  ...ITEM_FIELDS,
  'termType',
  'approvalMode',
] as const;

/** 달력에 있는 'YYYY-MM-DD' 인가 */
function isDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/**
 * 서명 준비 본문을 읽을 수 있는가. 값의 종류가 틀리면(모르는 termType · 날짜가 아닌 validUntil 등)
 * 백엔드는 입력값 검사까지 가지 못하고 COMMON400 을 준다. 빠진 값은 여기서 보지 않는다.
 */
export function signingBodyReadable(body: unknown): body is Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false;
  const values = body as Record<string, unknown>;
  const fits = (field: string, check: (value: unknown) => boolean) =>
    values[field] === undefined || values[field] === null || check(values[field]);
  return (
    ['paymentMethodId', ...AMOUNT_FIELDS].every((f) => fits(f, Number.isSafeInteger)) &&
    ITEM_FIELDS.every((f) => fits(f, (v) => typeof v === 'boolean')) &&
    fits('termType', (v) => TERM_TYPES.includes(v)) &&
    fits('approvalMode', (v) => APPROVAL_MODES.includes(v)) &&
    fits('validUntil', isDate)
  );
}

/** 서명 준비 본문 검사. 백엔드(MandateReqDTO.SigningOptions)와 같은 규칙과 메시지다 */
export function signingBodyErrors(body: Record<string, unknown>): Record<string, string> | null {
  const errors: Record<string, string> = {};
  for (const field of REQUIRED) {
    if (body[field] === undefined || body[field] === null) errors[field] = '널이어서는 안됩니다';
  }
  for (const field of AMOUNT_FIELDS) {
    if (!errors[field] && Number(body[field]) <= 0) errors[field] = '0보다 커야 합니다';
  }
  const limitsGiven = AMOUNT_FIELDS.every((f) => typeof body[f] === 'number');
  if (limitsGiven && Number(body.monthlyLimit) < Number(body.perPaymentLimit)) {
    errors.monthlyLimitAtLeastPerPaymentLimit = '월 한도는 1회 한도 이상이어야 합니다.';
  }
  if (!ITEM_FIELDS.some((f) => body[f] === true)) {
    errors.anyItemAllowed = '허용 항목을 하나 이상 골라 주세요.';
  }
  const dated = body.validUntil !== undefined && body.validUntil !== null;
  if (!errors.termType && (body.termType === 'CUSTOM') !== dated) {
    errors.validUntilOnlyForCustom = '유효기간을 직접 입력할 때만 validUntil 을 보내 주세요.';
  }
  return Object.keys(errors).length ? errors : null;
}

/** 한국 날짜 'YYYY-MM-DD'. 한국은 서머타임이 없어 늘 UTC+9 다 */
export const seoulDate = (now: number) =>
  new Date(now + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** start 에서 months 달 뒤의 하루 전. 그 달에 없는 날이면 말일로 본다 (8월 31일의 6개월 뒤는 2월 말일) */
function monthsEnd(start: string, months: number): string {
  const [year = 0, month = 1, day = 1] = start.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  const end = new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay) - 1));
  return end.toISOString().slice(0, 10);
}

/** 유효기간(한국 날짜, 시작과 끝 모두 포함). 직접 정한 끝이 오늘부터 1년 안이 아니면 null */
export function validityOf(
  { termType, validUntil }: Pick<SigningBody, 'termType' | 'validUntil'>,
  now: number,
): Pick<MandateDocument, 'validFrom' | 'validUntil'> | null {
  const validFrom = seoulDate(now);
  const oneYearEnd = monthsEnd(validFrom, 12);
  if (termType === 'SIX_MONTHS') return { validFrom, validUntil: monthsEnd(validFrom, 6) };
  if (termType === 'ONE_YEAR') return { validFrom, validUntil: oneYearEnd };
  // 'YYYY-MM-DD' 는 글자 순서가 날짜 순서와 같다
  if (!validUntil || validUntil < validFrom || validUntil > oneYearEnd) return null;
  return { validFrom, validUntil };
}

/** 화면에 보여 줄 권한 증명서 */
export function documentOf(
  user: MockUser,
  card: MockPaymentMethod,
  body: SigningBody,
  validity: Pick<MandateDocument, 'validFrom' | 'validUntil'>,
): MandateDocument {
  return {
    holderName: user.name || user.email,
    email: user.email,
    cardCompany: card.cardCompany,
    cardLast4: card.cardLast4,
    perPaymentLimit: body.perPaymentLimit,
    monthlyLimit: body.monthlyLimit,
    allowedItems: [
      ...(body.allowFlight ? (['FLIGHT'] as const) : []),
      ...(body.allowStay ? (['STAY'] as const) : []),
      ...(body.allowExperience ? (['EXPERIENCE'] as const) : []),
    ],
    ...validity,
    approvalMode: body.approvalMode,
  };
}

export const newSigningRequestId = () => `msr_${randomBase64Url(16)}`;

/** 서명 원문: 키를 알파벳 순으로 적은 공백 없는 JSON. 유효기간 종류(termType)는 들어가지 않는다 */
export function signedPayloadOf(
  request: { signingRequestId: string; userId: number; paymentMethodId: number; issuedAt: string },
  document: MandateDocument,
): string {
  const values = { type: 'trupass.mandate.v1', ...request, ...document };
  return JSON.stringify(
    Object.fromEntries(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1))),
  );
}

/** 패스키 서명에 쓸 challenge: 서명 원문(UTF-8)의 SHA-256 */
export async function challengeOf(signedPayload: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signedPayload));
  return toBase64Url(new Uint8Array(hash));
}
