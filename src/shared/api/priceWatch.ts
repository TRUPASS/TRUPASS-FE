// 조건부 자동 결제. 끝난 검색의 조건으로 서버가 정한 시각에 다시 검색하고, 합계가 목표가 이하가 되면 자동 결제로 넘긴다.
// 화면은 걸고 멈추고 읽기만 한다. 서명 원문 · 서명 결과는 console · 분석 · 에러 리포트에 넣지 않는다.
import type { AuthenticationResponseJSON } from '@simplewebauthn/browser';
import { authFetchAs } from '@/shared/auth/authFetch';
import { readReason, type AutoPaymentReason } from './autoPayment';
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
  type Check,
} from './read';
import { readSigning, type TermsSigning } from './signing';

const isDate: Check<string> = (v): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isClock: Check<string> = (v): v is string => typeof v === 'string' && /^\d{2}:\d{2}/.test(v);

/** 서명한 조건과 건 뒤의 것이 함께 갖는 칸 */
interface Conditions {
  destination: string;
  /** 'YYYY-MM-DD' */
  departureDate: string;
  returnDate: string | null;
  targetAmount: number;
  currency: string;
  /** 이날(한국 날짜)까지 찾는다 */
  deadline: string;
  intervalHours: number;
  /** 하루 중 다시 검색하는 시각 (한국 시간 'HH:mm') */
  checkTimes: string[];
  waitMinutes: number;
  nightPaymentAgreed: boolean;
}

const readConditions = (v: Record<string, unknown>): Conditions => ({
  destination: need(v.destination, isText),
  departureDate: need(v.departureDate, isDate),
  returnDate: orNull(v.returnDate, isDate),
  targetAmount: need(v.targetAmount, isCount),
  currency: need(v.currency, isText),
  deadline: need(v.deadline, isDate),
  intervalHours: need(v.intervalHours, isId),
  checkTimes: all(v.checkTimes, (time) => need(time, isClock).slice(0, 5)),
  waitMinutes: need(v.waitMinutes, isId),
  nightPaymentAgreed: need(v.nightPaymentAgreed, isFlag),
});

/** 서버가 확정한 조건 */
export interface PriceWatchTerms extends Conditions {
  travelerIds: number[];
}

export type PriceWatchStatus = Schemas['PriceWatchStatus'] | 'UNKNOWN';

export interface PriceWatch extends Conditions {
  priceWatchId: number;
  status: PriceWatchStatus;
  reason: AutoPaymentReason | null;
  /** 조건을 가져온 검색 */
  sourceSearchId: number;
  sourceVersionNo: number;
  roundCount: number;
  /** 최근 회차의 합계. 조건에 맞는 조합이 없었거나 아직 확인하지 않았으면 null */
  lastAmount: number | null;
  lowestAmount: number | null;
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  /** 최근 회차의 검색 */
  roundSearchId: number | null;
  /** 아직 끝나지 않았다. 한 사람에 하나뿐이다 */
  active: boolean;
  createdAt: string;
  finishedAt: string | null;
}

const knownStatus = isOneOf<Schemas['PriceWatchStatus']>(
  'WATCHING',
  'SEARCHING',
  'BUYING',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED',
  'FAILED',
);

function readPriceWatch(raw: unknown): PriceWatch {
  const v = record(raw);
  const status = need(v.status, isText);
  return {
    ...readConditions(v),
    priceWatchId: need(v.priceWatchId, isId),
    status: knownStatus(status) ? status : 'UNKNOWN',
    reason: readReason(v.reason),
    sourceSearchId: need(v.sourceSearchId, isId),
    sourceVersionNo: need(v.sourceVersionNo, isId),
    roundCount: need(v.roundCount, isCount),
    lastAmount: orNull(v.lastAmount, isCount),
    lowestAmount: orNull(v.lowestAmount, isCount),
    lastCheckedAt: orNull(v.lastCheckedAt, isTime),
    nextCheckAt: orNull(v.nextCheckAt, isTime),
    roundSearchId: orNull(v.roundSearchId, isId),
    active: need(v.active, isFlag),
    createdAt: need(v.createdAt, isTime),
    finishedAt: orNull(v.finishedAt, isTime),
  };
}

/** 거는 데 서명할 준비. 아직 아무것도 걸리지 않는다. 다시 부르면 먼저 받은 것은 쓸 수 없게 된다 */
export async function preparePriceWatchSigning(
  owner: number,
  body: Schemas['PriceWatchSigningBody'],
): Promise<TermsSigning<PriceWatchTerms>> {
  const res = await apiClient.POST('/price-watches/signing-options', {
    body,
    fetch: authFetchAs(owner),
  });
  return readResult(res, (raw) =>
    readSigning(raw, (v) => ({
      ...readConditions(v),
      travelerIds: all(v.travelerIds, (id) => need(id, isId)),
    })),
  );
}

/** 서명한 조건으로 건다. 서명은 한 번만 쓸 수 있어, 응답을 받지 못했으면 다시 보내지 않고 목록을 본다 */
export async function registerPriceWatch(
  owner: number,
  signingRequestId: string,
  credential: AuthenticationResponseJSON,
): Promise<PriceWatch> {
  const res = await apiClient.POST('/price-watches', {
    body: { signingRequestId, credential: { ...credential } },
    fetch: authFetchAs(owner),
  });
  return readResult(res, readPriceWatch);
}

/** 멈추기 응답을 기다리는 시간. 지나면 화면이 목록을 다시 읽는다 */
const STOP_WAIT_MS = 15_000;

/** 멈춘다. 이미 끝났으면 지금 상태를 그대로 주고, 결제가 시작됐으면 AUTOPAY409_2 다 */
export async function cancelPriceWatch(owner: number, priceWatchId: number): Promise<PriceWatch> {
  const res = await apiClient.POST('/price-watches/{priceWatchId}/cancel', {
    params: { path: { priceWatchId } },
    fetch: authFetchAs(owner),
    signal: AbortSignal.timeout(STOP_WAIT_MS),
  });
  return readResult(res, readPriceWatch);
}

/** 내 조건부 자동 결제. 최근에 건 것부터 */
export async function getPriceWatches(owner: number): Promise<PriceWatch[]> {
  const res = await apiClient.GET('/price-watches', { fetch: authFetchAs(owner) });
  return readResult(res, (raw) => all(record(raw).priceWatches, readPriceWatch));
}
