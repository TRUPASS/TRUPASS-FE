// 자동 결제 (백엔드 AutoPaymentController, docs/auto-payment-api.md). 화면은 결제를 요청하지 않고 상태만 읽는다.
import { authFetchAs } from '@/shared/auth/authFetch';
import { apiClient, type Schemas } from './client';
import {
  all,
  isCount,
  isFlag,
  isId,
  isOneOf,
  isText,
  isTime,
  need,
  orNull,
  readResult,
  record,
} from './read';
import { readSigning, type TermsSigning } from './signing';

/** 상태. FE 가 모르는 상태는 UNKNOWN 으로 두고, 기다리는 것으로도 끝난 것으로도 보지 않는다 */
export type AutoPaymentStatus = Schemas['AutoPaymentStatus'] | 'UNKNOWN';
/** 결제하지 않고 끝난 까닭. 모르는 까닭은 UNKNOWN 으로 두고 "자동 결제하지 않았습니다"로 보여 준다 */
export type AutoPaymentReason = Schemas['AutoPaymentReason'] | 'UNKNOWN';
/** 돈이 어떻게 됐는지. 모르는 값이면 돈이 빠지지 않았다고 말하지 않는다 */
export type AutoPaymentCharge = Schemas['AutoPaymentCharge'] | 'UNKNOWN';

/** 검색할 때 켠 자동 결제 한 건. 견적을 받기 전에는 주문 · 금액 · 카드가 null 이다 */
export interface AutoPayment {
  autoPaymentId: number;
  searchId: number;
  versionNo: number;
  status: AutoPaymentStatus;
  reason: AutoPaymentReason | null;
  charge: AutoPaymentCharge;
  checkoutId: number | null;
  orderName: string | null;
  /** 확정 금액. 이 금액으로 결제한다 */
  amount: number | null;
  /** 검색에서 본 금액 */
  searchedAmount: number | null;
  currency: string | null;
  card: { cardCompany: string; cardLast4: string } | null;
  /** 결제 예정 시각. 조합 안내 메일을 보내기 전에는 null */
  scheduledAt: string | null;
  /** 지금 멈출 수 있는지 */
  cancellable: boolean;
  /** 확정 금액이 이 금액을 넘으면 결제하지 않는다. 서명을 받기 전에 켠 것은 null */
  maxAmount: number | null;
}

/** 서버의 시각과 그것을 받은 때. 남은 시간은 이 둘로 세고, 기기의 시각과 비교하지 않는다 */
export interface ServerClock {
  serverTime: string;
  /** 응답을 받은 때 (performance.now()). 캐시에서 꺼낸 값도 그동안 흐른 시간을 뺄 수 있게 함께 둔다 */
  receivedAt: number;
}

export interface MyAutoPayment extends ServerClock {
  /** true 가 아니면 자동 결제 화면을 보여 주지 않는다 */
  available: boolean;
  /** 지금 켤 수 없는 까닭. 켤 수 있으면 null */
  blocked: { code: string; message: string } | null;
  /** 기다리거나 결제하는 중인 자동 결제. 없으면 null */
  pending: AutoPayment | null;
}

/** 한 검색의 자동 결제. 켜지 않은 검색이면 autoPayment 가 null 이다 */
export interface AutoPaymentState extends ServerClock {
  autoPayment: AutoPayment | null;
}

const knownStatus = isOneOf<Schemas['AutoPaymentStatus']>(
  'PREPARING',
  'SCHEDULED',
  'PAYING',
  'COMPLETED',
  'SKIPPED',
  'CANCELLED',
  'FAILED',
);
const knownReason = isOneOf<Schemas['AutoPaymentReason']>(
  'SEARCH_FAILED',
  'TRAVELER_COUNT_MISMATCH',
  'TRAVELER_CHANGED',
  'PASSPORT_EXPIRES',
  'OVER_BUDGET',
  'OVER_TARGET',
  'NIGHT_NOT_AGREED',
  'TERMS_NOT_SIGNED',
  'OVER_PAYMENT_LIMIT',
  'OVER_MONTHLY_LIMIT',
  'MANDATE_UNAVAILABLE',
  'CARD_UNAVAILABLE',
  'DATE_CONFLICT',
  'QUOTE_FAILED',
  'QUOTE_TOO_SHORT',
  'NOTICE_NOT_SENT',
  'FEATURE_OFF',
  'QUOTE_EXPIRED',
  'OTHER_PAYMENT_RUNNING',
  'CARD_DECLINED',
  'BOOKING_FAILED',
  'UNDER_REVIEW',
  'PAYMENT_FAILED',
  'USER',
  'MAIL_LINK',
  'SEARCH_CANCELED',
  'COMBINATION_CHANGED',
  'REVISION_REQUESTED',
  'DIRECT_PAYMENT',
  'WITHDRAWN',
);
const knownCharge = isOneOf<Schemas['AutoPaymentCharge']>(
  'NONE',
  'PENDING',
  'PAID',
  'REFUNDED',
  'UNDER_REVIEW',
);

/** 끝난 까닭. 모르는 값이면 'UNKNOWN' */
export function readReason(v: unknown): AutoPaymentReason | null {
  const reason = orNull(v, isText);
  return reason === null || knownReason(reason) ? reason : 'UNKNOWN';
}

function readAutoPayment(raw: unknown): AutoPayment {
  const v = record(raw);
  const status = need(v.status, isText);
  const charge = need(v.charge, isText);
  const card = v.card == null ? null : record(v.card);
  return {
    autoPaymentId: need(v.autoPaymentId, isId),
    searchId: need(v.searchId, isId),
    versionNo: need(v.versionNo, isId),
    status: knownStatus(status) ? status : 'UNKNOWN',
    reason: readReason(v.reason),
    charge: knownCharge(charge) ? charge : 'UNKNOWN',
    checkoutId: orNull(v.checkoutId, isId),
    orderName: orNull(v.orderName, isText),
    amount: orNull(v.amount, isCount),
    searchedAmount: orNull(v.searchedAmount, isCount),
    currency: orNull(v.currency, isText),
    card: card && {
      cardCompany: need(card.cardCompany, isText),
      cardLast4: need(card.cardLast4, isText),
    },
    scheduledAt: orNull(v.scheduledAt, isTime),
    cancellable: need(v.cancellable, isFlag),
    maxAmount: orNull(v.maxAmount, isCount),
  };
}

/** 자동 결제를 켤 조건. 서버가 최대 금액(결제 권한의 1회 한도)을 넣어 확정한다 */
export type AutoPaymentTerms = Schemas['AutoPaymentTerms'];

const isString = (v: unknown): v is string => typeof v === 'string';

/**
 * 자동 결제를 켜는 데 서명할 준비. 검색은 시작하지 않고 하루 검색 횟수도 줄지 않는다.
 * 다시 부르면 먼저 받은 서명 준비 결과는 쓸 수 없게 된다.
 */
export async function prepareAutoPaymentSigning(
  owner: number,
  body: Schemas['AutoPaymentSigningBody'],
): Promise<TermsSigning<AutoPaymentTerms>> {
  const res = await apiClient.POST('/auto-payments/signing-options', {
    body,
    fetch: authFetchAs(owner),
  });
  return readResult(res, (raw) =>
    readSigning(raw, (v) => ({
      // 적지 않은 문장은 빈 글자로 온다
      flightSentence: need(v.flightSentence, isText),
      staySentence: need(v.staySentence, isString),
      experienceSentence: need(v.experienceSentence, isString),
      travelerIds: all(v.travelerIds, (id) => need(id, isId)),
      maxAmount: need(v.maxAmount, isCount),
      currency: need(v.currency, isText),
      waitMinutes: need(v.waitMinutes, isId),
    })),
  );
}

const readClock = (v: Record<string, unknown>, receivedAt: number): ServerClock => ({
  serverTime: need(v.serverTime, isTime),
  receivedAt,
});

type Result = { data?: { result?: unknown }; error?: unknown; response: Response };

const readState = (res: Result, receivedAt: number): AutoPaymentState =>
  readResult(res, (raw) => {
    const v = record(raw);
    return {
      ...readClock(v, receivedAt),
      autoPayment: v.autoPayment == null ? null : readAutoPayment(v.autoPayment),
    };
  });

/** 이 검색의 자동 결제 상태 */
export async function getSearchAutoPayment(
  owner: number,
  { searchId, versionNo }: { searchId: number; versionNo: number },
): Promise<AutoPaymentState> {
  const res = await apiClient.GET('/searches/{searchId}/versions/{versionNo}/auto-payment', {
    params: { path: { searchId, versionNo } },
    fetch: authFetchAs(owner),
  });
  return readState(res, performance.now());
}

/**
 * 멈추기의 답을 기다리는 시간. 결제가 시작되기 전에 다시 누를 수 있어야 하므로 답이 오지 않는 요청을 붙잡고 있지 않는다.
 * 끊은 요청도 서버에서는 멈췄을 수 있다. 여러 번 보내도 된다
 */
const STOP_WAIT_MS = 15_000;

/** 자동 결제를 멈춘다. 이미 결제가 시작됐으면 AUTOPAY409_2 다 */
export async function cancelAutoPayment(
  owner: number,
  autoPaymentId: number,
): Promise<AutoPaymentState> {
  const res = await apiClient.POST('/auto-payments/{autoPaymentId}/cancel', {
    params: { path: { autoPaymentId } },
    fetch: authFetchAs(owner),
    signal: AbortSignal.timeout(STOP_WAIT_MS),
  });
  return readState(res, performance.now());
}

/** 내 자동 결제: 켤 수 있는지와 기다리는 것. owner(화면을 연 사람)의 토큰으로만 묻는다 */
export async function getMyAutoPayment(owner: number): Promise<MyAutoPayment> {
  const res = await apiClient.GET('/auto-payments/me', { fetch: authFetchAs(owner) });
  const receivedAt = performance.now();
  return readResult(res, (raw) => {
    const v = record(raw);
    const blocked = v.blocked == null ? null : record(v.blocked);
    return {
      ...readClock(v, receivedAt),
      available: need(v.available, isFlag),
      blocked: blocked && {
        code: need(blocked.code, isText),
        message: need(blocked.message, isText),
      },
      pending: v.pending == null ? null : readAutoPayment(v.pending),
    };
  });
}

/**
 * 메일 링크의 토큰으로 멈춘다. 로그인 정보를 보내지 않는다(authFetch 의 OPEN_PATH). 토큰은 부르는 화면의 상태로만 두고 어디에도 남기지 않는다.
 * 돌려준 상태가 CANCELLED 일 때만 멈춘 것이다. 모르는 값이면 'UNKNOWN'.
 */
export async function cancelAutoPaymentByToken(
  token: string,
): Promise<'CANCELLED' | 'SKIPPED' | 'UNKNOWN'> {
  const res = await apiClient.POST('/auto-payments/cancel-by-token', {
    body: { token },
    signal: AbortSignal.timeout(STOP_WAIT_MS),
  });
  return readResult(res, (raw) => {
    const status = need(record(raw).status, isText);
    return status === 'CANCELLED' || status === 'SKIPPED' ? status : 'UNKNOWN';
  });
}
