// 주문(결제) (백엔드 CheckoutController). 로그인이 필요하다.
// 초안(createCheckout) → 승인(approveCheckout) → 진행 상태(getCheckout) 순서다. 돈은 승인한 뒤에만 움직인다.
// 승인하기 전이면 진행 상태에 초안이 함께 온다. 새로고침한 결제 확인이 이것으로 이어진다.
// 끝난 예약은 환불 견적(getCancellationQuote)을 본 뒤 취소(cancelCheckout)하고, 진행 상태로 결과를 본다.
// 금액은 모두 서버가 정한 값이고 여기서 더하거나 빼지 않는다. 여행자 · 재확인 토큰은 저장소 · console · 에러 리포트에 넣지 않는다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { ApiError, apiClient, unwrapResult, type Schemas } from './client';
import { STEP_UP_HEADER } from './passkey';
import {
  all,
  isCount,
  isId,
  isOneOf,
  isRecord,
  isText,
  isTime,
  Malformed,
  need,
  readResult,
  record,
} from './read';

export type CreateCheckoutBody = Schemas['CreateCheckoutBody'];
export type OfferCategory = Schemas['OfferCategory'];
/** UNKNOWN: 나중에 생긴 상태라 모른다. 끝났다고도 실패했다고도 하지 않는다 */
export type CheckoutStatus = Schemas['CheckoutStatus'] | 'UNKNOWN';
export type CheckoutStepType = Schemas['CheckoutStepType'];
export type CheckoutStepStatus = Schemas['CheckoutStepStatus'];
export type CheckoutDraftItem = Schemas['CheckoutDraftItem'];

export interface CheckoutDraftTraveler {
  travelerId: number;
  nameKo: string | null;
  familyName: string;
  givenName: string;
  /** 끝 4자리만 남기고 가린 여권번호 */
  passportNumberMasked: string | null;
  /** 입국일부터 6개월 안에 여권이 만료된다. 알리기만 하고 결제는 막지 않는다 */
  passportExpiresSoon: boolean;
}

/** 승인 화면이 보여 주는 주문 초안. 판매자 견적으로 금액이 정해졌고 돈은 아직 움직이지 않았다 */
export interface CheckoutDraft extends Omit<Schemas['CheckoutDraft'], 'travelers'> {
  travelers: CheckoutDraftTraveler[];
}

export interface CheckoutStep {
  type: CheckoutStepType;
  /** 판매자. COLLECT(내 카드 결제)는 'trupass' */
  merchantId: string;
  status: CheckoutStepStatus;
  errorCode: string | null;
}

/** 예약 취소 요청의 진행과 결과 */
export interface CheckoutCancellation {
  requestedAt: string;
  /** 요청할 때 확인한 환불 금액 */
  agreedRefundAmount: number;
  /** 실제로 돌려준 금액. 아직이면 null */
  refundedAmount: number | null;
  /** 취소가 끝난 시각. CANCELLED 가 아니면 null */
  cancelledAt: string | null;
  /** 취소하지 못한 까닭. 주문이 COMPLETED 면 판매자가 거절해 예약이 그대로다 */
  errorCode: string | null;
}

/** 지금 취소하면 돌려받을 금액. 물을 때마다 판매자가 다시 정한다 */
export interface CancellationQuote {
  checkoutId: number;
  totalAmount: number;
  refundAmount: number;
  feeAmount: number;
  currency: string;
  items: { title: string; amount: number; refundAmount: number; feeAmount: number }[];
}

/** 주문 진행 상태. 판매자 이름과 단계별 시각은 오지 않는다 */
export interface CheckoutProgress {
  checkoutId: number;
  status: CheckoutStatus;
  totalAmount: number;
  currency: string;
  failureCode: string | null;
  /** 주문 항목. 단계와 merchantId 로 맞춘다. 하나라도 읽지 못했으면 비어 있다 */
  items: CheckoutDraftItem[];
  steps: CheckoutStep[];
  createdAt: string;
  approvedAt: string | null;
  finishedAt: string | null;
  /** 마지막 예약 취소 요청. 취소를 요청한 적이 없으면 null */
  cancellation: CheckoutCancellation | null;
  /** AI 자동 결제로 승인된 주문이다. 값이 없으면 false 로 본다 */
  autoPaid: boolean;
  /** 승인 전 초안. 승인했거나 읽지 못했으면 null */
  draft: CheckoutDraft | null;
}

const isCategory = isOneOf<OfferCategory>('FLIGHT', 'STAY', 'EXPERIENCE');
const isStatus = isOneOf<CheckoutStatus>(
  'DRAFT',
  'IN_PROGRESS',
  'COMPENSATING',
  'CANCELLING',
  'COMPLETED',
  'COMPENSATED',
  'CANCELLED',
  'NEEDS_MANUAL_REVIEW',
);
const isStepType = isOneOf<CheckoutStepType>('HOLD', 'COLLECT', 'PAY', 'CONFIRM');
const isStepStatus = isOneOf<CheckoutStepStatus>(
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'COMPENSATED',
  'COMPENSATION_FAILED',
);

/** 모든 줄을 읽는다. 하나라도 읽지 못하면 null (금액 화면에서 줄을 조용히 빠뜨리지 않는다) */
function parseAll<T>(v: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(v)) return null;
  const items: T[] = [];
  for (const raw of v) {
    const item = parse(raw);
    if (item === null) return null;
    items.push(item);
  }
  return items;
}

function parseDraftItem(v: unknown): CheckoutDraftItem | null {
  if (!isRecord(v)) return null;
  const { merchantId, category, title, amount, searchedAmount } = v;
  if (!isText(merchantId) || !isCategory(category) || !isText(title)) return null;
  if (!isCount(amount) || !isCount(searchedAmount)) return null;
  return { merchantId, category, title, amount, searchedAmount };
}

function parseDraftTraveler(v: unknown): CheckoutDraftTraveler | null {
  if (!isRecord(v)) return null;
  // 값이 없으면 null 로 온다. 키가 빠져 와도 없는 것으로 본다
  const { travelerId, nameKo = null, familyName, givenName, passportNumberMasked = null } = v;
  // 알림일 뿐이라 키가 없거나 읽지 못해도 초안을 버리지 않는다
  const passportExpiresSoon = v.passportExpiresSoon === true;
  if (!isId(travelerId) || !isText(familyName) || !isText(givenName)) return null;
  if (nameKo !== null && typeof nameKo !== 'string') return null;
  if (passportNumberMasked !== null && !isText(passportNumberMasked)) return null;
  return {
    travelerId,
    nameKo,
    familyName,
    givenName,
    passportNumberMasked,
    passportExpiresSoon,
  };
}

function parseDraft(v: unknown): CheckoutDraft | null {
  if (!isRecord(v) || !isRecord(v.card)) return null;
  const { checkoutId, status, orderName, totalAmount, currency } = v;
  const { priceChanged, passkeyRequired, expiresAt } = v;
  const { cardCompany, cardLast4 } = v.card;
  const items = parseAll(v.items, parseDraftItem);
  const travelers = parseAll(v.travelers, parseDraftTraveler);
  if (!isId(checkoutId) || status !== 'DRAFT' || !isText(orderName)) return null;
  if (!items?.length || !travelers || !isId(totalAmount) || !isText(currency)) return null;
  if (typeof priceChanged !== 'boolean' || typeof passkeyRequired !== 'boolean') return null;
  if (!isTime(expiresAt) || !isText(cardCompany) || !isText(cardLast4)) return null;
  return {
    checkoutId,
    status,
    orderName,
    items,
    totalAmount,
    currency,
    priceChanged,
    passkeyRequired,
    expiresAt,
    card: { cardCompany, cardLast4 },
    travelers,
  };
}

function parseStep(v: unknown): CheckoutStep | null {
  if (!isRecord(v)) return null;
  const { type, merchantId, status, errorCode = null } = v;
  if (!isStepType(type) || !isText(merchantId) || !isStepStatus(status)) return null;
  if (errorCode !== null && !isText(errorCode)) return null;
  return { type, merchantId, status, errorCode };
}

function parseCancellation(v: unknown): CheckoutCancellation | null {
  if (!isRecord(v)) return null;
  const { requestedAt, agreedRefundAmount } = v;
  const { refundedAmount = null, cancelledAt = null, errorCode = null } = v;
  if (!isTime(requestedAt) || !isCount(agreedRefundAmount)) return null;
  if (refundedAmount !== null && !isCount(refundedAmount)) return null;
  if (cancelledAt !== null && !isTime(cancelledAt)) return null;
  if (errorCode !== null && !isText(errorCode)) return null;
  return { requestedAt, agreedRefundAmount, refundedAmount, cancelledAt, errorCode };
}

function parseProgress(v: unknown): CheckoutProgress | null {
  if (!isRecord(v)) return null;
  const { checkoutId, status, totalAmount, currency, createdAt } = v;
  const { failureCode = null, approvedAt = null, finishedAt = null } = v;
  const steps = parseAll(v.steps, parseStep);
  const cancellation = v.cancellation == null ? null : parseCancellation(v.cancellation);
  if (v.cancellation != null && !cancellation) return null;
  if (!isId(checkoutId) || !isText(status) || !steps) return null;
  if (!isCount(totalAmount) || !isText(currency) || !isTime(createdAt)) return null;
  if (failureCode !== null && !isText(failureCode)) return null;
  if (approvedAt !== null && !isTime(approvedAt)) return null;
  if (finishedAt !== null && !isTime(finishedAt)) return null;
  // 초안과 항목은 읽지 못해도 진행 상태를 버리지 않는다: 이미 승인된 주문인지는 알아야 한다
  const draft = status === 'DRAFT' ? parseDraft(v.draft) : null;
  return {
    checkoutId,
    status: isStatus(status) ? status : 'UNKNOWN',
    totalAmount,
    currency,
    failureCode,
    items: parseAll(v.items, parseDraftItem) ?? [],
    steps,
    createdAt,
    approvedAt,
    finishedAt,
    cancellation,
    autoPaid: v.autoPaid === true,
    draft: draft?.checkoutId === checkoutId ? draft : null,
  };
}

/**
 * 주문 초안을 만든다. 고른 조합의 항공 · 숙소를 판매자 견적으로 확정하고 결제 권한으로 허락받는다. 돈은 움직이지 않는다.
 * 부를 때마다 새 초안이 생기므로 사용자가 [결제 금액 확인]을 눌렀을 때만 부른다.
 * owner(버튼을 누른 사람)의 토큰으로만 보낸다. 그사이 다른 계정으로 바뀌었으면 보내지 않고 AccountChangedError 다.
 */
export async function createCheckout(
  body: CreateCheckoutBody,
  owner: number,
): Promise<CheckoutDraft> {
  const res = await apiClient.POST('/checkouts', { body, fetch: authFetchAs(owner) });
  const draft = parseDraft(unwrapResult(res));
  if (!draft) throw new ApiError(res.response.status, res.data);
  return draft;
}

/**
 * 초안을 승인하고 결제를 시작한다. 초안의 passkeyRequired 가 true 면 재확인 토큰(action CHECKOUT_APPROVE)을 싣는다.
 * 응답을 받지 못했으면 다시 보내지 말고 getCheckout 으로 승인됐는지부터 본다. owner 는 createCheckout 과 같다.
 */
export async function approveCheckout(
  checkoutId: number,
  owner: number,
  stepUpToken?: string,
): Promise<CheckoutProgress> {
  const path = { checkoutId };
  const res = await apiClient.POST('/checkouts/{checkoutId}/approve', {
    params:
      stepUpToken === undefined ? { path } : { path, header: { [STEP_UP_HEADER]: stepUpToken } },
    fetch: authFetchAs(owner),
  });
  const progress = parseProgress(unwrapResult(res));
  if (progress?.checkoutId !== checkoutId) throw new ApiError(res.response.status, res.data);
  return progress;
}

/** 주문의 진행 상태. 승인 전이면 여행자 정보가 든 초안이 함께 오므로 owner(묻기 시작한 사람)의 토큰으로만 묻는다 */
export async function getCheckout(checkoutId: number, owner: number): Promise<CheckoutProgress> {
  const res = await apiClient.GET('/checkouts/{checkoutId}', {
    params: { path: { checkoutId } },
    fetch: authFetchAs(owner),
  });
  const progress = parseProgress(unwrapResult(res));
  if (progress?.checkoutId !== checkoutId) throw new ApiError(res.response.status, res.data);
  return progress;
}

/**
 * 지금 취소하면 돌려받을 금액. 판매자에게 물어 오고 아무것도 바뀌지 않는다. owner(버튼을 누른 사람)의 토큰으로만 묻는다.
 * 완료된 예약이 아니면 CHECKOUT409_1, 출발일이 됐으면 CHECKOUT409_7
 */
export async function getCancellationQuote(
  checkoutId: number,
  owner: number,
  signal?: AbortSignal,
): Promise<CancellationQuote> {
  const res = await apiClient.GET('/checkouts/{checkoutId}/cancellation', {
    params: { path: { checkoutId } },
    signal,
    fetch: authFetchAs(owner),
  });
  return readResult(res, (raw) => {
    const v = record(raw);
    const items = all(v.items, (item) => {
      const { title, amount, refundAmount, feeAmount } = record(item);
      return {
        title: need(title, isText),
        amount: need(amount, isCount),
        refundAmount: need(refundAmount, isCount),
        feeAmount: need(feeAmount, isCount),
      };
    });
    if (v.checkoutId !== checkoutId || items.length === 0) throw new Malformed();
    return {
      checkoutId,
      totalAmount: need(v.totalAmount, isCount),
      refundAmount: need(v.refundAmount, isCount),
      feeAmount: need(v.feeAmount, isCount),
      currency: need(v.currency, isText),
      items,
    };
  });
}

/**
 * 예약을 취소하고 환불을 시작한다. refundAmount 는 화면에서 확인받은 견적의 값 그대로다. 지금 돌려받을 금액이 그보다 줄었으면
 * 취소하지 않고 CHECKOUT409_8 이다. 응답을 받지 못했으면 다시 보내지 말고 getCheckout 으로 시작됐는지부터 본다.
 */
export async function cancelCheckout(
  checkoutId: number,
  refundAmount: number,
  owner: number,
  stepUpToken: string,
): Promise<CheckoutProgress> {
  const res = await apiClient.POST('/checkouts/{checkoutId}/cancellation', {
    params: { path: { checkoutId }, header: { [STEP_UP_HEADER]: stepUpToken } },
    body: { refundAmount },
    fetch: authFetchAs(owner),
  });
  const progress = parseProgress(unwrapResult(res));
  if (progress?.checkoutId !== checkoutId) throw new ApiError(res.response.status, res.data);
  return progress;
}
