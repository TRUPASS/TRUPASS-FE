// Mock 결제수단의 응답 모양. 백엔드(PaymentMethodController · PaymentMethodResDTO)와 같은 형식으로 돌려준다.
import type { Schemas } from '@/shared/api/client';
import type { MockPaymentMethod } from '../db';

/** PG 고객 키. 사용자마다 하나이고 다시 조회해도 같은 값이다 */
export const customerKeyOf = (userId: number) => `tp_cus_mock_${userId}`;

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
