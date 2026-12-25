// 결제 권한 등록 폼의 값과 검증. 백엔드(MandateReqDTO · MandateValidity)와 같은 규칙을 보내기 전에 먼저 본다.
import type { MandateApprovalMode, MandateTerms, MandateTermType } from '@/shared/api/mandate';
import { isCalendarDate, lastDayOfTerm } from '@/shared/lib/seoulDate';

/** 폼에 적힌 값. 금액은 칸에 보이는 글자("2,000,000") 그대로다 */
export interface MandateDraft {
  /** 고른 카드. 아직 고르지 않았으면 null */
  paymentMethodId: number | null;
  perPaymentLimit: string;
  monthlyLimit: string;
  allowFlight: boolean;
  allowStay: boolean;
  allowExperience: boolean;
  termType: MandateTermType;
  /** 직접 정한 끝 날짜 'YYYY-MM-DD'. termType 이 CUSTOM 일 때만 쓴다 */
  validUntil: string;
  approvalMode: MandateApprovalMode;
}

/** 폼을 처음 열었을 때의 값 (시안의 기본 선택) */
export const INITIAL_DRAFT: MandateDraft = {
  paymentMethodId: null,
  perPaymentLimit: '2,000,000',
  monthlyLimit: '5,000,000',
  allowFlight: true,
  allowStay: true,
  allowExperience: false,
  termType: 'ONE_YEAR',
  validUntil: '',
  approvalMode: 'PASSKEY_EVERY_PAYMENT',
};

/** 에러를 보여 줄 자리 */
export type MandateField =
  'paymentMethodId' | 'perPaymentLimit' | 'monthlyLimit' | 'allowedItems' | 'validUntil';
export type MandateFieldErrors = Partial<Record<MandateField, string>>;

/** 칸마다 커서를 옮길 자리의 id. 검사에 걸리면 첫 번째로 걸린 칸으로 간다 */
export const FIELD_ID: Record<MandateField, string> = {
  paymentMethodId: 'md-card',
  perPaymentLimit: 'md-per',
  monthlyLimit: 'md-month',
  allowedItems: 'md-items',
  validUntil: 'md-until',
};

/** 금액 칸의 글자를 원 단위 숫자로 읽는다. 쉼표와 빈칸은 무시한다. 1원 이상의 정수가 아니면 null */
export function parseAmount(text: string): number | null {
  const digits = text.replace(/[,\s]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  const amount = Number(digits);
  return amount > 0 && Number.isSafeInteger(amount) ? amount : null;
}

/** 유효기간의 마지막 날. 직접 정한 날짜가 없거나 오늘부터 1년 안이 아니면 null. today 는 한국 날짜 */
export function validUntilOf(
  { termType, validUntil }: Pick<MandateDraft, 'termType' | 'validUntil'>,
  today: string,
): string | null {
  if (termType === 'SIX_MONTHS') return lastDayOfTerm(today, 6);
  const oneYearEnd = lastDayOfTerm(today, 12);
  if (termType === 'ONE_YEAR') return oneYearEnd;
  // 'YYYY-MM-DD' 는 글자 순서가 날짜 순서와 같다
  const allowed = isCalendarDate(validUntil) && validUntil >= today && validUntil <= oneYearEnd;
  return allowed ? validUntil : null;
}

const AMOUNT_ERROR = '1원 이상의 금액을 숫자로 입력해 주세요.';

/** 폼의 값을 검사한다. 모두 맞으면 서버로 보낼 조건(terms)을, 아니면 칸별 에러를 돌려준다 */
export function readDraft(
  draft: MandateDraft,
  today: string,
): { terms: MandateTerms } | { errors: MandateFieldErrors } {
  const { paymentMethodId, allowFlight, allowStay, allowExperience, termType, approvalMode } =
    draft;
  const perPaymentLimit = parseAmount(draft.perPaymentLimit);
  const monthlyLimit = parseAmount(draft.monthlyLimit);
  const validUntil = validUntilOf(draft, today);

  const errors: MandateFieldErrors = {};
  if (paymentMethodId === null) errors.paymentMethodId = '결제수단을 선택해 주세요.';
  if (perPaymentLimit === null) errors.perPaymentLimit = AMOUNT_ERROR;
  if (monthlyLimit === null) errors.monthlyLimit = AMOUNT_ERROR;
  else if (perPaymentLimit !== null && monthlyLimit < perPaymentLimit) {
    errors.monthlyLimit = '월 누적 한도는 1회 결제 한도 이상이어야 합니다.';
  }
  if (!allowFlight && !allowStay && !allowExperience) {
    errors.allowedItems = '허용 항목을 하나 이상 선택해 주세요.';
  } else if (approvalMode === 'AUTO_AFTER_NOTICE' && !(allowFlight && allowStay)) {
    // 서버는 등록할 때 막지 않고, 자동 결제를 켤 때 거절한다 (MANDATE422_1)
    errors.allowedItems = '자동 결제를 하려면 항공권과 숙소를 모두 허용해야 합니다.';
  }
  if (validUntil === null) {
    errors.validUntil = draft.validUntil
      ? '유효기간은 오늘부터 1년 이내로 정해 주세요.'
      : '유효기간이 끝나는 날짜를 입력해 주세요.';
  }
  if (
    paymentMethodId === null ||
    perPaymentLimit === null ||
    monthlyLimit === null ||
    validUntil === null ||
    Object.keys(errors).length > 0
  ) {
    return { errors };
  }
  return {
    terms: {
      paymentMethodId,
      perPaymentLimit,
      monthlyLimit,
      allowFlight,
      allowStay,
      allowExperience,
      termType,
      // 6개월 · 1년의 끝 날짜는 서버가 정한다. 함께 보내면 거절된다
      ...(termType === 'CUSTOM' && { validUntil }),
      approvalMode,
    },
  };
}
