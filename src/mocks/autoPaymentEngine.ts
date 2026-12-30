// 자동 결제의 상태를 흐른 시간으로 정하는 규칙 (백엔드 AutoPaymentStore · Preparer · Payer). 결제는 서버가 하므로 요청이 올 때
// 그사이 일어났어야 할 일을 차례로 적는다. MSW 와 흐름 검사의 가짜 백엔드(scripts/flow)가 함께 쓴다.
// 가짜 백엔드에서는 Node 가 타입만 지우고 이 파일을 그대로 읽으므로 값은 import 하지 않는다.
import type { Schemas } from '@/shared/api/client';

type View = Schemas['AutoPayment'];
export type AutoPaymentReason = Schemas['AutoPaymentReason'];

/** 목 서버에 남는 자동 결제 한 건. 시각은 epoch ms */
export interface MockAutoPayment {
  autoPaymentId: number;
  userId: number;
  searchId: number;
  versionNo: number;
  travelerIds: number[];
  /** 탈퇴해 메일 링크를 지웠다 */
  linkErased?: boolean;
  status: View['status'];
  reason: AutoPaymentReason | null;
  charge: View['charge'];
  checkoutId: number | null;
  orderName: string | null;
  amount: number | null;
  searchedAmount: number | null;
  currency: string | null;
  card: Schemas['CheckoutCard'] | null;
  createdAt: number;
  noticeSentAt: number | null;
  scheduledAt: number | null;
  finishedAt: number | null;
  /** 메일을 보낸 뒤 결제까지 기다리는 시간. 없으면 3분 */
  waitMs?: number;
  /** 서명한 최대 금액. 확정 금액이 넘으면 결제하지 않는다 */
  maxAmount?: number;
}

/** 견적을 받아 적는 값 */
export type AutoPaymentQuote = Required<{
  [
    K in 'checkoutId' | 'orderName' | 'amount' | 'searchedAmount' | 'currency' | 'card'
  ]: NonNullable<MockAutoPayment[K]>;
}>;

export interface AutoPaymentOutcome {
  status: 'COMPLETED' | 'FAILED';
  reason: AutoPaymentReason | null;
  charge: View['charge'];
  endedAt: number;
}

/** 자동 결제가 기대는 것: 검색 · 견적 · 주문. 서버마다 자기 데이터로 답한다 */
export interface AutoPaymentWorld {
  searchOf(payment: MockAutoPayment): {
    status: Schemas['SearchStatus'];
    endedAt?: number;
  };
  /** 주문 초안을 만든다. 만들지 못하면 그 까닭. 만들었지만 결제하면 안 되면(예산 초과) stop 에 까닭을 적는다 */
  quote(
    payment: MockAutoPayment,
    at: number,
  ): AutoPaymentReason | (AutoPaymentQuote & { stop?: AutoPaymentReason });
  /** 주문을 승인해 결제를 시작한다. 시작하지 못하면 그 까닭 */
  approve(payment: MockAutoPayment, at: number): AutoPaymentReason | null;
  /** 결제와 예약이 끝났으면 그 결과, 진행 중이면 null */
  outcomeOf(payment: MockAutoPayment): AutoPaymentOutcome | null;
}

/** 검색이 끝나고 견적을 받을 때까지 · 안내 메일을 보낼 때까지 · 예정 시각이 지나고 서버가 알아챌 때까지 */
export const QUOTE_MS = 2000;
export const NOTICE_MS = 4000;
export const CHECK_MS = 2000;
/** 메일을 보낸 뒤 결제까지 */
export const WAIT_MS = 180_000;

/** 검색을 시작하며 켠 자동 결제. 번호는 저장할 때 붙인다 */
export const newAutoPayment = (
  request: Pick<
    MockAutoPayment,
    'userId' | 'searchId' | 'versionNo' | 'travelerIds' | 'createdAt' | 'waitMs' | 'maxAmount'
  >,
): Omit<MockAutoPayment, 'autoPaymentId'> => ({
  ...request,
  status: 'PREPARING',
  reason: null,
  charge: 'NONE',
  checkoutId: null,
  orderName: null,
  amount: null,
  searchedAmount: null,
  currency: null,
  card: null,
  noticeSentAt: null,
  scheduledAt: null,
  finishedAt: null,
});

const waiting = (p: MockAutoPayment) => p.status === 'PREPARING' || p.status === 'SCHEDULED';

/** 아직 끝나지 않았다 (회원마다 하나뿐이다) */
export const autoPaymentActive = (p: MockAutoPayment) => waiting(p) || p.status === 'PAYING';

const close = (
  p: MockAutoPayment,
  status: 'SKIPPED' | 'CANCELLED' | 'FAILED',
  reason: AutoPaymentReason,
  finishedAt: number,
): MockAutoPayment => ({ ...p, status, reason, finishedAt });

/** 사용자가 한 일로 멈춘다. 결제를 시작했거나 이미 끝났으면 그대로 둔다 */
export const stopped = (p: MockAutoPayment, reason: AutoPaymentReason, at: number) =>
  waiting(p) ? close(p, 'CANCELLED', reason, at) : p;

/** 메일 링크의 토큰. 조합 안내 메일을 보낼 때 생긴다. 실제 서버는 짐작할 수 없는 값을 만들고 해시만 둔다 */
export const stopTokenOf = (p: MockAutoPayment) =>
  p.noticeSentAt === null || p.linkErased ? null : `mock-stop-${p.autoPaymentId}`;

/** 탈퇴하면 기다리던 것은 멈추고, 고른 여행자와 메일 링크를 지운다. 나머지 기록은 남는다 */
export const withdrawn = (p: MockAutoPayment, at: number): MockAutoPayment => ({
  ...stopped(p, 'WITHDRAWN', at),
  travelerIds: [],
  linkErased: true,
});

function step(p: MockAutoPayment, now: number, world: AutoPaymentWorld): MockAutoPayment | null {
  if (p.status === 'PREPARING') {
    const { status, endedAt } = world.searchOf(p);
    if (endedAt === undefined || endedAt > now) return null;
    if (status === 'FAILED') return close(p, 'SKIPPED', 'SEARCH_FAILED', endedAt);
    if (status === 'CANCELED') return close(p, 'CANCELLED', 'SEARCH_CANCELED', endedAt);
    if (p.amount === null) {
      const at = endedAt + QUOTE_MS;
      if (now < at) return null;
      const quoted = world.quote(p, at);
      if (typeof quoted === 'string') return close(p, 'SKIPPED', quoted, at);
      const { stop, ...quote } = quoted;
      return stop ? close({ ...p, ...quote }, 'SKIPPED', stop, at) : { ...p, ...quote };
    }
    const noticeSentAt = endedAt + NOTICE_MS;
    if (now < noticeSentAt) return null;
    const scheduledAt = noticeSentAt + (p.waitMs ?? WAIT_MS);
    return { ...p, status: 'SCHEDULED', noticeSentAt, scheduledAt };
  }
  if (p.status === 'SCHEDULED') {
    const at = p.scheduledAt! + CHECK_MS;
    if (now < at) return null;
    const refused = world.approve(p, at);
    return refused
      ? close(p, 'FAILED', refused, at)
      : { ...p, status: 'PAYING', charge: 'PENDING' };
  }
  if (p.status === 'PAYING') {
    const outcome = world.outcomeOf(p);
    if (!outcome) return null;
    const { status, reason, charge, endedAt } = outcome;
    return { ...p, status, reason, charge, finishedAt: endedAt };
  }
  return null;
}

/** now 까지 일어났어야 할 일을 모두 적은 자동 결제. 바뀐 것이 없으면 받은 것을 그대로 준다 */
export function advanced(
  payment: MockAutoPayment,
  now: number,
  world: AutoPaymentWorld,
): MockAutoPayment {
  let current = payment;
  for (;;) {
    const next = step(current, now, world);
    if (!next) return current;
    current = next;
  }
}

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

/** API 가 주는 모양 */
export function autoPaymentView(p: MockAutoPayment): View {
  return {
    autoPaymentId: p.autoPaymentId,
    searchId: p.searchId,
    versionNo: p.versionNo,
    status: p.status,
    reason: p.reason,
    charge: p.charge,
    checkoutId: p.checkoutId,
    orderName: p.orderName,
    amount: p.amount,
    searchedAmount: p.searchedAmount,
    currency: p.currency,
    card: p.card,
    noticeSentAt: iso(p.noticeSentAt),
    scheduledAt: iso(p.scheduledAt),
    cancellable: waiting(p),
    maxAmount: p.maxAmount ?? null,
    createdAt: new Date(p.createdAt).toISOString(),
    finishedAt: iso(p.finishedAt),
  };
}

/** 결제를 시작하지 않고 끝났다는 알림. 사용자가 멈췄거나 결제를 시작한 뒤에 끝난 것은 null (AutoPaymentStore.announceNotPaid) */
export function notPaidNotice(p: MockAutoPayment) {
  const neverStarted =
    p.status === 'SKIPPED' ||
    // 예정 시각에 승인하지 못한 것. 승인한 뒤 실패한 주문은 예약의 결과로 알린다
    (p.status === 'FAILED' && p.finishedAt === p.scheduledAt! + CHECK_MS);
  if (!neverStarted) return null;
  return {
    type: 'AUTO_PAYMENT_NOT_PAID' as const,
    subject: p.orderName ?? 'AI 자동 결제',
    checkoutId: null,
    searchId: p.searchId,
    createdAt: p.finishedAt!,
  };
}
