// Mock 결제수단의 응답 모양. 백엔드(PaymentMethodController · PaymentMethodResDTO)와 같은 형식으로 돌려준다.
import type { Schemas } from '@/shared/api/client';
import type { MockPaymentMethod } from '../db';

/** PG 고객 키. 사용자마다 하나이고 다시 조회해도 같은 값이다. 토스가 22자 이상만 받으므로 0 으로 채운다 */
export const customerKeyOf = (userId: number) => `tp_cus_mock_${String(userId).padStart(20, '0')}`;

/** 목록의 카드 한 건. 누구의 카드인지(userId)는 응답에 없다 */
export function paymentMethodView(method: MockPaymentMethod): Schemas['PaymentMethod'] {
  return {
    paymentMethodId: method.paymentMethodId,
    cardCompany: method.cardCompany,
    cardType: method.cardType,
    cardLast4: method.cardLast4,
    expiryMonth: method.expiryMonth,
    expiryYear: method.expiryYear,
    status: method.status,
    linkedToMandate: method.linkedToMandate,
    createdAt: method.createdAt,
  };
}

const AUTH_KEY_MAX = 300;
const CUSTOMER_KEY_MAX = 64;

function textError(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || !value.trim()) return '공백일 수 없습니다';
  return value.length > max ? `크기가 0에서 ${max} 사이여야 합니다` : null;
}

/** 카드 등록 본문 검사. 백엔드(PaymentMethodReqDTO.Register)와 같은 규칙과 메시지다: 둘 다 @NotBlank · @Size */
export function registerBodyErrors(body: unknown): Record<string, string> | null {
  const { authKey, customerKey } = (body ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const authKeyError = textError(authKey, AUTH_KEY_MAX);
  const customerKeyError = textError(customerKey, CUSTOMER_KEY_MAX);
  if (authKeyError) errors.authKey = authKeyError;
  if (customerKeyError) errors.customerKey = customerKeyError;
  return Object.keys(errors).length ? errors : null;
}

/** 결제수단 에러의 상태와 문구 (백엔드 PaymentErrorCode 와 같다) */
export const PAYMENT_ERRORS = {
  PAYMENT400_1: { status: 400, message: '고객 키가 올바르지 않습니다.' },
  PAYMENT404_2: { status: 404, message: '결제수단을 찾을 수 없습니다.' },
  PAYMENT409_1: {
    status: 409,
    message: '결제 권한에 연결된 결제수단은 삭제할 수 없습니다. 결제 권한을 먼저 폐기해 주세요.',
  },
  PAYMENT422_3: { status: 422, message: '카드 등록이 승인되지 않았습니다.' },
  PAYMENT502_1: { status: 502, message: '결제사 서버에 오류가 발생했습니다.' },
  PAYMENT504_1: { status: 504, message: '결제사 응답 시간이 초과됐습니다.' },
} as const;
export type PaymentErrorCode = keyof typeof PAYMENT_ERRORS;

/** 백엔드 Mock PG 처럼 인증 키의 앞부분으로 실패를 고른다. 실패가 아니면 null */
export function pgFailureOf(authKey: string): PaymentErrorCode | null {
  if (authKey.startsWith('fail_')) return 'PAYMENT422_3';
  if (authKey.startsWith('timeout_')) return 'PAYMENT504_1';
  if (authKey.startsWith('error_')) return 'PAYMENT502_1';
  return null;
}

/** 인증 키로 정해지는 카드. check_ 로 시작하면 체크카드이고, 끝 4자리는 인증 키에서 만든다 (같은 키면 같은 카드) */
export function cardOf(authKey: string): Pick<MockPaymentMethod, 'cardType' | 'cardLast4'> {
  // 자바 String.hashCode() 와 같은 계산이다
  let hash = 0;
  for (let i = 0; i < authKey.length; i += 1) hash = (hash * 31 + authKey.charCodeAt(i)) | 0;
  return {
    cardType: authKey.startsWith('check_') ? 'CHECK' : 'CREDIT',
    cardLast4: String(((hash % 10_000) + 10_000) % 10_000).padStart(4, '0'),
  };
}
