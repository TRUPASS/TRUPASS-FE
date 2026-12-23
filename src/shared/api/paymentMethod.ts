// 결제수단(카드) (백엔드 PaymentMethodController)
// customerKey · authKey · 재확인 토큰은 console · 분석 · 에러 리포트에 넣지 않는다.
import { ApiError, apiClient, unwrap, unwrapResult } from './client';
import { STEP_UP_HEADER } from './passkey';

export type CardType = 'CREDIT' | 'CHECK';

/** 등록한 카드 한 건 */
export interface PaymentMethod {
  paymentMethodId: number;
  /** 카드사 */
  cardCompany: string;
  /** CREDIT(신용) · CHECK(체크) */
  cardType: CardType;
  /** 카드 번호 끝 4자리. PG 가 가린 자리는 * 로 온다 */
  cardLast4: string;
  /** 유효기간 월 · 연(4자리). PG 가 주지 않으면 null */
  expiryMonth: number | null;
  expiryYear: number | null;
  status: 'ACTIVE' | 'DELETED';
  /** 유효한 결제 권한에 묶여 있는가. 묶인 카드는 삭제할 수 없다 */
  linkedToMandate: boolean;
  /** 등록 시각 (ISO 8601) */
  createdAt: string;
}

export interface PaymentMethodList {
  /** PG 카드 등록창을 열 때 넘기는 고객 키. 사용자마다 하나다 */
  customerKey: string;
  /** 최근 등록 순. 삭제한 카드는 없다 */
  paymentMethods: PaymentMethod[];
}

/** 카드 등록에 보내는 값 */
export interface CardRegistration {
  /** PG 카드 등록창이 성공 주소로 돌려준 인증 키. 한 번만 쓸 수 있다 */
  authKey: string;
  /** 등록창을 열 때 쓴 고객 키 */
  customerKey: string;
}

/** 응답이 약속한 형식이 아닐 때 (필수 값이 빠졌을 때) */
function malformed(response: Response, body: unknown): ApiError {
  return new ApiError(response.status, body);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isInteger = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isIntegerOrNull = (v: unknown): v is number | null => v === null || isInteger(v);

function parsePaymentMethod(v: unknown): PaymentMethod | null {
  if (!isRecord(v)) return null;
  const { paymentMethodId, cardCompany, cardType, cardLast4, status, linkedToMandate, createdAt } =
    v;
  // 값이 없으면 null 로 온다. 키가 빠져 와도 없는 것으로 본다
  const { expiryMonth = null, expiryYear = null } = v;
  if (!isInteger(paymentMethodId) || !isText(cardCompany) || !isText(cardLast4)) return null;
  if (cardType !== 'CREDIT' && cardType !== 'CHECK') return null;
  if (!isIntegerOrNull(expiryMonth) || !isIntegerOrNull(expiryYear)) return null;
  if (status !== 'ACTIVE' && status !== 'DELETED') return null;
  if (typeof linkedToMandate !== 'boolean' || !isText(createdAt)) return null;
  return {
    paymentMethodId,
    cardCompany,
    cardType,
    cardLast4,
    expiryMonth,
    expiryYear,
    status,
    linkedToMandate,
    createdAt,
  };
}

/** 내 카드 목록(최근 등록 순)과 고객 키. 카드가 없으면 빈 배열이다 */
export async function listPaymentMethods(): Promise<PaymentMethodList> {
  const res = await apiClient.GET('/payment-methods');
  const result: unknown = unwrapResult(res);
  if (!isRecord(result) || !isText(result.customerKey) || !Array.isArray(result.paymentMethods)) {
    throw malformed(res.response, res.data);
  }
  const paymentMethods = result.paymentMethods.map(parsePaymentMethod);
  if (paymentMethods.some((m) => m === null)) throw malformed(res.response, res.data);
  return {
    customerKey: result.customerKey,
    paymentMethods: paymentMethods as PaymentMethod[],
  };
}

/** 카드 등록. 재확인 토큰(action PAYMENT_METHOD_REGISTER)이 필요하다. 등록한 카드를 돌려준다 */
export async function registerPaymentMethod(
  { authKey, customerKey }: CardRegistration,
  stepUpToken: string,
): Promise<PaymentMethod> {
  const res = await apiClient.POST('/payment-methods', {
    params: { header: { [STEP_UP_HEADER]: stepUpToken } },
    body: { authKey, customerKey },
  });
  const method = parsePaymentMethod(unwrapResult(res));
  if (!method) throw malformed(res.response, res.data);
  return method;
}

/** 카드 삭제. 재확인 토큰(action PAYMENT_METHOD_DELETE, targetId 는 paymentMethodId)이 필요하다 */
export async function deletePaymentMethod(
  paymentMethodId: number,
  stepUpToken: string,
): Promise<void> {
  const res = await apiClient.DELETE('/payment-methods/{paymentMethodId}', {
    params: { path: { paymentMethodId }, header: { [STEP_UP_HEADER]: stepUpToken } },
  });
  // 이 응답에는 result 가 없다. 성공 여부만 본다
  const data = unwrap(res);
  if (data.isSuccess === false) throw new ApiError(res.response.status, data);
}
