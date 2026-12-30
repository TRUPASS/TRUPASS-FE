import { delay, http, HttpResponse, type JsonBodyType } from 'msw';
import type { Schemas } from '@/shared/api/client';
import { MOCK_SCENARIO_PARAM } from '@/shared/api/client';
import { env } from '@/shared/lib/env';
import { seoulDate } from '@/shared/lib/seoulDate';
import { autoPaymentView, newAutoPayment, stopped, stopTokenOf } from './autoPaymentEngine';
import { pendingAutoPayment, settleAutoPayments, stopAutoPayments } from './autoPayments';
import { mockDb, type MockUser } from './db';
import {
  ACCESS_TTL_S,
  REFRESH_TTL_S,
  ROTATE_MIN_S,
  SESSION_TTL_S,
  accountFromIdToken,
  created,
  failure,
  ok,
} from './fixtures/auth';
import {
  cancellationQuoteOf,
  CHECKOUT_ERRORS,
  checkoutBodyErrors,
  checkoutBodyUnreadable,
  checkoutProgressOf,
  checkoutRunning,
  draftView,
  mandateRefusal,
  parseCancelScenario,
  parseCheckoutScenario,
  passportExpiresBefore,
  quoteOf,
  usedThisMonth,
  type CheckoutErrorCode,
} from './fixtures/checkout';
import {
  asksPasskey,
  challengeOf,
  documentOf,
  MANDATE_ERRORS,
  mandateView,
  newSigningRequestId,
  registerMandateBodyErrors,
  signedPayloadOf,
  SIGNING_TTL_S,
  signingBodyErrors,
  signingBodyReadable,
  validityOf,
  type MandateErrorCode,
} from './fixtures/mandate';
import {
  canResend,
  DOCUMENT_ERRORS,
  documentsIn,
  documentsOf,
  fileNameOf,
  isDocumentType,
  mailOf,
  pdfOf,
} from './fixtures/documents';
import {
  AUTO_PAY_CLOSED,
  AUTO_PAY_SOON,
  AUTO_PAY_SOON_MS,
  AUTO_PAYMENT_ERRORS,
  autoPaymentBlock,
  AUTO_PAYMENT_SIGNING,
  autoPaymentErrors,
  autoPaymentTermsErrors,
  CHECK_MINUTE,
  DEFAULT_WAIT_MINUTES,
  PRICE_WATCH_SIGNING,
  priceWatchTermsErrors,
  type AutoPaymentErrorCode,
} from './fixtures/autoPayment';
import { atNight, checkTimesOf, deadlineAllowed, priceWatchView } from './priceWatchEngine';
import { newTermsSigning, signedTerms, termsSigningView } from './fixtures/signing';
import { calendarNameOf, calendarOf } from './fixtures/calendar';
import { selectionError, type MockSelection } from './fixtures/offers';
import {
  CHALLENGE_TTL_S,
  PASSKEY_LIMIT,
  RESET_CLOSED,
  RESET_WAIT_MS,
  RESET_WINDOW_MS,
  RESETS_PER_DAY,
  STEP_UP_ACTIONS,
  STEP_UP_TOKEN,
  STEP_UP_TTL_S,
  TARGET_ID,
  assertionOptions,
  canApproveDelete,
  credentialShaped,
  passkeyError,
  passkeyView,
  randomBase64Url,
  readCredential,
  registrationOptions,
  type PasskeyErrorCode,
} from './fixtures/passkey';
import {
  cardOf,
  customerKeyOf,
  PAYMENT_ERRORS,
  paymentMethodView,
  pgFailureOf,
  registerBodyErrors,
  type PaymentErrorCode,
} from './fixtures/payment';
import { PLACE_SCENARIO_ERRORS, placeMapInfoFor, placeRecommendationFor } from './fixtures/places';
import { TERMS, agreementView, isProfileErrors, readProfile } from './fixtures/profile';
import {
  TRAVELER_ERRORS,
  TRAVELER_LIMIT,
  rangeError,
  readPassport,
  readProfile as readTraveler,
  travelerView,
  type TravelerErrorCode,
} from './fixtures/travelers';
import { newNotices, notificationView, type MockNotification } from './fixtures/notifications';
import { paymentsOf } from './fixtures/payments';
import { sharedTripOf, shareLinkOf, shareUntil } from './fixtures/share';
import { departed, myTripsOf, tripDetailOf, tripOf, tripSummaryOf } from './fixtures/trips';
import {
  ANSWER_ERRORS,
  answerError,
  type AnswerError,
  combinationOf,
  offersOf,
  parseSearchScenario,
  progressOf,
  recentSearchesOf,
  searchPhase,
  searchRunning,
  TRIP,
  versionOf,
  versionSummaryOf,
  type MockSearch,
  type SearchScenario,
} from './fixtures/search';

// API 주소로 나가는 요청만 매칭한다. `*/payment-methods` 처럼 호스트를 가리지 않으면 이름이 같은 화면 주소
// (/account/payment-methods · /account/passkeys)를 새로고침할 때 화면 대신 Mock 응답이 나온다.
// 실제 요청은 주소 끝의 `/` 를 떼고 나가므로 여기서도 뗀다.
const apiBase = env.apiBaseUrl.replace(/\/+$/, '');
const api = (path: string) => `${apiBase}${path}`;

// Mock 토큰은 사용자와 만료 시각을 그대로 담는다 (서버 쪽 저장 없이 검사할 수 있게).
// refresh token 에는 세션이 끝나는 시각도 담는다: 토큰을 바꿔도 세션 끝은 미뤄지지 않는다
let tokenSeq = 0;
function issueTokens(user: MockUser, sessionEndsAt = Date.now() + SESSION_TTL_S * 1000) {
  const now = Date.now();
  tokenSeq += 1;
  // 백엔드처럼 남은 시간은 세션 끝을 넘지 않는다 (access token 은 최소 1초)
  const sessionExpiresIn = Math.max(0, Math.floor((sessionEndsAt - now) / 1000));
  const accessTokenExpiresIn = Math.max(1, Math.min(ACCESS_TTL_S, sessionExpiresIn));
  const refreshTokenExpiresIn = Math.min(REFRESH_TTL_S, sessionExpiresIn);
  return {
    tokenType: 'Bearer',
    accessToken: `mock-access.${user.userId}.${now + accessTokenExpiresIn * 1000}.${tokenSeq}`,
    accessTokenExpiresIn,
    refreshToken: `mock-refresh.${user.userId}.${now + refreshTokenExpiresIn * 1000}.${tokenSeq}.${sessionEndsAt}`,
    refreshTokenExpiresIn,
    sessionExpiresIn,
  };
}

/**
 * 'mock-refresh.<userId>.<만료>.<번호>.<세션 끝>' 을 읽는다. 형식이 틀렸으면 null. 만료됐는지는 부르는 쪽이 본다
 * (만료와 폐기는 에러 코드가 다르다). 세션 끝이 없는 토큰은 토큰 만료를 세션 끝으로 본다.
 */
function readRefreshToken(token: string) {
  const [prefix, userId, expiresAt, , sessionEndsAt] = token.split('.');
  const id = Number(userId);
  const until = Number(expiresAt);
  if (prefix !== 'mock-refresh' || !Number.isInteger(id) || !Number.isFinite(until)) return null;
  const ends = Number(sessionEndsAt ?? expiresAt);
  return { userId: id, expiresAt: until, sessionEndsAt: Number.isFinite(ends) ? ends : until };
}

/** 'mock-access.<userId>.<만료>.<번호>' 을 읽는다. 형식이 틀렸거나 만료됐으면 null */
function readToken(token: string, kind: 'access' | 'refresh'): number | null {
  const [prefix, userId, expiresAt] = token.split('.');
  if (prefix !== `mock-${kind}` || Number(expiresAt) <= Date.now()) return null;
  const id = Number(userId);
  return Number.isInteger(id) ? id : null;
}

/** 내 정보 (백엔드 UserResDTO.Me). 회원 정보 입력 전이면 닉네임 · 출생 연도가 null 이고 profileCompleted 가 false 다 */
function me(user: MockUser) {
  const profile = user.profile;
  return {
    userId: user.userId,
    email: user.email,
    name: user.name,
    pictureUrl: null,
    nickname: profile?.nickname ?? null,
    birthYear: profile?.birthYear ?? null,
    gender: profile?.gender ?? null,
    interests: [...(profile?.interests ?? [])].sort(),
    agreements: agreementView(profile),
    profileCompleted: profile !== undefined,
    createdAt: user.createdAt,
  };
}

const json = (body: JsonBodyType, status = 200) => HttpResponse.json(body, { status });

/** 로그인한 사람. 토큰이 없거나 틀렸으면 백엔드와 같은 401 응답을 돌려준다 */
function signedInUser(request: Request): MockUser | Response {
  const header = request.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) {
    return json(failure('COMMON401', '인증이 필요합니다.'), 401);
  }
  const userId = readToken(header.slice('Bearer '.length), 'access');
  if (userId === null) {
    return json(failure('COMMON401_1', 'access token이 올바르지 않거나 만료됐습니다.'), 401);
  }
  const user = mockDb.findUser(userId);
  if (!user) return json(failure('USER404_1', '사용자를 찾을 수 없습니다.'), 404);
  // 탈퇴한 회원의 access token 은 만료까지 남지만 백엔드처럼 USER401_1 로 거절한다
  if (user.withdrawnAt) return json(failure('USER401_1', '탈퇴한 계정입니다.'), 401);
  // 자동 결제는 서버가 혼자 진행한다. 요청을 받을 때 그사이 일어났어야 할 일을 먼저 적는다
  settleAutoPayments(user.userId, Date.now());
  return user;
}

/** 자동 결제 에러 응답 (백엔드 AutoPaymentErrorCode 와 같은 상태 · 문구) */
function autoPaymentFailure(code: AutoPaymentErrorCode): Response {
  const { status, message } = AUTO_PAYMENT_ERRORS[code];
  return json(failure(code, message), status);
}

/** 지금 자동 결제를 켤 수 있는가. available 은 서버가 이 회원에게 열었는지, blocked 는 켤 수 없는 까닭 */
function autoPaymentReady(request: Request, { userId }: MockUser, now: number) {
  const available = new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM) !== AUTO_PAY_CLOSED;
  const pending = pendingAutoPayment(userId);
  const blocked = autoPaymentBlock(
    available,
    pending !== undefined,
    mockDb.activeMandateOf(userId, now),
    mockDb.paymentMethodsOf(userId),
  );
  return { available, pending, blocked };
}

/** 이 여행자들로 자동 결제를 켤 수 없으면 그 까닭의 응답. 서명 준비와 서명한 뒤에 모두 본다 */
function autoPaymentRefused(request: Request, user: MockUser, travelerIds: number[]) {
  const { blocked } = autoPaymentReady(request, user, Date.now());
  // 코드에 상태가 적혀 있다 (MANDATE404_2 → 404)
  if (blocked) {
    return json(failure(blocked.code, blocked.message), Number(/\d{3}/.exec(blocked.code)![0]));
  }
  for (const id of travelerIds) {
    const found = ownTraveler(user, id);
    if (found instanceof Response) return found;
    if (!found.passport) return checkoutFailure('CHECKOUT400_3');
  }
  return null;
}

/**
 * 이 조건으로 조건부 자동 결제를 걸 수 없으면 그 까닭의 응답 (백엔드 PriceWatchRegisterService.requireAllowed 와 같은 순서).
 * 서명 준비와 서명한 뒤에 모두 본다. 기다리는 자동 결제가 있어도 걸 수 있다
 */
function priceWatchRefused(
  request: Request,
  user: MockUser,
  terms: Schemas['PriceWatchTerms'],
  { baseAmount, adults, endsOn }: { baseAmount: number; adults: number; endsOn: string },
) {
  const now = Date.now();
  const { userId } = user;
  if (mockDb.priceWatchesOf(userId).some((w) => priceWatchView(w, now).active)) {
    return autoPaymentFailure('AUTOPAY409_3');
  }
  const { available } = autoPaymentReady(request, user, now);
  const mandate = mockDb.activeMandateOf(userId, now);
  const cards = mockDb.paymentMethodsOf(userId);
  const blocked = autoPaymentBlock(available, false, mandate, cards);
  if (blocked) {
    return json(failure(blocked.code, blocked.message), Number(/\d{3}/.exec(blocked.code)![0]));
  }
  if (!deadlineAllowed(terms.deadline, terms.departureDate, now)) {
    return autoPaymentFailure('AUTOPAY422_2');
  }
  if (terms.deadline > mandate!.document.validUntil) return autoPaymentFailure('AUTOPAY422_3');
  const over = mandateRefusal(mandate, terms.targetAmount, 0);
  if (over) return mandateFailure(over);
  if (baseAmount <= terms.targetAmount) return autoPaymentFailure('AUTOPAY422_1');
  const travelers = [];
  for (const id of terms.travelerIds) {
    const found = ownTraveler(user, id);
    if (found instanceof Response) return found;
    travelers.push(found);
  }
  if (travelers.length !== adults) return checkoutFailure('CHECKOUT400_2');
  if (travelers.some((t) => !t.passport)) return checkoutFailure('CHECKOUT400_3');
  if (travelers.some((t) => passportExpiresBefore(t, endsOn))) {
    return checkoutFailure('CHECKOUT400_4');
  }
  return null;
}

/** 조건을 가져올 검색의 합계 · 인원 · 여행 날짜. 끝나지 않은 검색이면 COMBINATION409_1 */
function watchSource(request: Request, key: { searchId: number; versionNo: number }) {
  const search = ownSearch(request, {
    searchId: String(key.searchId),
    versionNo: String(key.versionNo),
  });
  if (search instanceof Response) return search;
  const now = Date.now();
  const combination = combinationOf(search, now);
  if (!combination) {
    return json(failure('COMBINATION409_1', '검색이 끝난 뒤에 조합을 바꿀 수 있습니다.'), 409);
  }
  const trip = tripOf(search, combination, { cardCompany: '', cardLast4: '' }, now);
  return {
    baseAmount: combination.totalAmount,
    adults: combination.flight.passengerCount,
    destination: trip.destinationName ?? '도쿄',
    // 고른 항공권이 날짜를 바꾼 대안이어도 처음 검색한 날짜로 다시 검색한다
    departureDate: TRIP.departDateFrom,
    returnDate: TRIP.returnDate,
    endsOn: trip.flight.inbound?.arrivingAt.slice(0, 10) ?? trip.stay.checkOut,
  };
}

/** 서명한 패스키가 이 사람 것인가. 맞으면 백엔드처럼 쓴 시각을 남기고 초기화 요청을 취소한다 */
function confirmOwnPasskey(userId: number, credentialId: string): boolean {
  const passkey = mockDb.findPasskeyByCredential(credentialId);
  if (passkey?.userId !== userId) return false;
  mockDb.touchPasskey(passkey.passkeyId);
  return true;
}

/** 패스키 · 재확인 에러 응답 (백엔드 PasskeyErrorCode 와 같은 상태 · 문구) */
function passkeyFailure(code: PasskeyErrorCode): Response {
  const { status, message } = passkeyError(code);
  return json(failure(code, message), status);
}

/** 여행자 에러 응답 (백엔드 TravelerErrorCode 와 같은 상태 · 문구) */
function travelerFailure(code: TravelerErrorCode): Response {
  const { status, message } = TRAVELER_ERRORS[code];
  return json(failure(code, message), status);
}

/** 주소의 여행자. 없거나 내 여행자가 아니면 TRAVELER404_1 */
function ownTraveler(user: MockUser, travelerId: unknown) {
  const found = mockDb.findTraveler(Number(travelerId));
  return found && found.userId === user.userId ? found : travelerFailure('TRAVELER404_1');
}

/** 결제수단 에러 응답 (백엔드 PaymentErrorCode 와 같은 상태 · 문구) */
function paymentFailure(code: PaymentErrorCode): Response {
  const { status, message } = PAYMENT_ERRORS[code];
  return json(failure(code, message), status);
}

/** 결제 권한 에러 응답 (백엔드 MandateErrorCode 와 같은 상태 · 문구) */
function mandateFailure(code: MandateErrorCode): Response {
  const { status, message } = MANDATE_ERRORS[code];
  return json(failure(code, message), status);
}

/** 주문 · 판매자 에러 응답 (백엔드 CheckoutErrorCode · MerchantErrorCode 와 같은 상태 · 문구) */
function checkoutFailure(code: CheckoutErrorCode): Response {
  const [status, message] = CHECKOUT_ERRORS[code];
  return json(failure(code, message), status);
}

/** 주소의 주문. 없거나 내 주문이 아니면 CHECKOUT404_1 */
function ownCheckout(user: MockUser, checkoutId: unknown) {
  const found = mockDb.findCheckout(Number(checkoutId));
  return found && found.userId === user.userId ? found : checkoutFailure('CHECKOUT404_1');
}

const INVALID_INPUT = (errors?: Record<string, string>) =>
  json(failure('COMMON400_1', '입력값이 올바르지 않습니다.', errors), 400);

/** 패스키 초기화의 상태 (백엔드 PasskeyResetService.view) */
function resetView(request: Request, { userId }: MockUser): Schemas['PasskeyReset'] {
  const now = Date.now();
  const open = mockDb.openPasskeyReset(userId, now);
  const at = (ms: number | undefined) => (ms === undefined ? null : new Date(ms).toISOString());
  return {
    available: new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM) !== RESET_CLOSED,
    status: !open ? 'NONE' : open.availableAt <= now ? 'READY' : 'WAITING',
    requestedAt: at(open?.requestedAt),
    availableAt: at(open?.availableAt),
    expiresAt: at(open?.expiresAt),
  };
}

/** 초기화를 요청했거나 끝냈다는 알림을 적는다. 그사이 온 다른 알림을 먼저 적어야 번호가 시간 순서대로 붙는다 */
function noteReset(user: MockUser, type: Schemas['NotificationType'], now: number) {
  noticesOf(user);
  mockDb.addNotification({
    userId: user.userId,
    type,
    subject: '패스키 초기화',
    checkoutId: null,
    createdAt: now,
    key: `${type}.${now}`,
  });
}

/** 결제 권한을 폐기하고 카드를 모두 지운다 (백엔드 OldCardRemover). 패스키를 초기화할 때와 새 첫 패스키를 등록할 때 한다 */
function removeOldCards(userId: number, now: number) {
  const mandate = mockDb.activeMandateOf(userId, now);
  if (mandate) mockDb.revokeMandate(userId, mandate.mandateId, now);
  for (const card of mockDb.paymentMethodsOf(userId)) {
    mockDb.deletePaymentMethod(card.paymentMethodId);
  }
}

/** 최근 순 목록의 한 쪽: size 건(기본 20, 1–50)과 다음 쪽을 읽을 때 넣는 값 */
function pageOf<T>(request: Request, list: T[], idOf: (item: T) => number) {
  const query = new URL(request.url).searchParams;
  const read = (name: string, otherwise: number, max: number) => {
    const value = Number(query.get(name) ?? otherwise);
    return Number.isInteger(value) && value >= 1 && value <= max ? value : null;
  };
  const before = read('before', Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  const size = read('size', 20, 50);
  if (before === null || size === null) return INVALID_INPUT();
  const found = list.filter((item) => idOf(item) < before);
  const items = found.slice(0, size);
  return { items, nextBefore: found.length > size ? idOf(items.at(-1)!) : null };
}

/** 이 사람의 알림을 최근 순으로. 그사이 정해진 주문의 결과를 먼저 적는다 */
function noticesOf({ userId }: MockUser): MockNotification[] {
  const known = mockDb.notificationsOf(userId);
  const now = Date.now();
  settleAutoPayments(userId, now);
  newNotices(
    mockDb.checkoutsOf(userId),
    mockDb.autoPaymentsOf(userId),
    mockDb.priceWatchesOf(userId),
    known,
    now,
  ).forEach(mockDb.addNotification);
  return mockDb.notificationsOf(userId);
}
const unreadIn = (list: MockNotification[]) => list.filter((n) => !n.read).length;

/** 요청 본문의 credential (인증기 응답). 객체가 아니면 null */
async function credentialFrom(request: Request): Promise<Record<string, unknown> | null> {
  const body = (await request.json().catch(() => null)) as { credential?: unknown } | null;
  const credential = body?.credential;
  return typeof credential === 'object' && credential !== null
    ? (credential as Record<string, unknown>)
    : null;
}

/**
 * 재확인 토큰(X-Step-Up-Token)을 검사하고 소모한다. 통과하면 null, 아니면 백엔드와 같은 에러 응답.
 * 헤더 없음(패스키 0개면 PASSKEY403_1, 있으면 PASSKEY403_2) → 형식 → 조회 겸 삭제 → 사용자 · action · targetId · 인증에 쓴 패스키.
 * 토큰은 조회하는 순간 지우므로 뒤의 검사에서 걸려도 다시 쓸 수 없다.
 */
function consumeStepUp(
  request: Request,
  user: MockUser,
  action: string,
  targetId?: string,
): Response | null {
  const token = request.headers.get('X-Step-Up-Token');
  if (!token?.trim()) {
    const none = mockDb.passkeysOf(user.userId).length === 0;
    return passkeyFailure(none ? 'PASSKEY403_1' : 'PASSKEY403_2');
  }
  if (!STEP_UP_TOKEN.test(token)) return passkeyFailure('PASSKEY403_3');
  const grant = mockDb.takeStepUpGrant(token);
  if (!grant || grant.expiresAt <= Date.now()) return passkeyFailure('PASSKEY403_3');
  const bound =
    grant.userId === user.userId && grant.action === action && grant.targetId === targetId;
  // 인증에 쓴 패스키가 그사이 지워졌으면 그 토큰도 쓸 수 없다
  if (!bound || !mockDb.findPasskey(grant.passkeyId)) return passkeyFailure('PASSKEY403_3');
  return null;
}

const SENTENCE_FIELDS = ['flightSentence', 'staySentence', 'experienceSentence'] as const;
const SENTENCE_MAX = 500;

/**
 * 검색 문장 검사. 백엔드(SearchReqDTO.Start)와 같은 규칙과 메시지다: 항공 문장은 @NotBlank,
 * 숙소 · 체험 문장은 @NotNull(빈 문자열은 된다), 셋 다 @Size(max = 500)
 */
function sentenceErrors(body: unknown): Record<string, string> | null {
  const errors: Record<string, string> = {};
  const record = (body ?? {}) as Record<string, unknown>;
  for (const field of SENTENCE_FIELDS) {
    const value = record[field];
    if (typeof value !== 'string') errors[field] = '널이어서는 안됩니다';
    else if (field === 'flightSentence' && !value.trim()) errors[field] = '공백일 수 없습니다';
    else if (value.length > SENTENCE_MAX)
      errors[field] = `크기가 0에서 ${SENTENCE_MAX} 사이여야 합니다`;
  }
  return Object.keys(errors).length ? errors : null;
}

/** 주소의 검색 · 버전을 찾는다. 없거나 내 검색이 아니면 404 */
function ownSearch(
  request: Request,
  params: Record<string, string | readonly string[] | undefined>,
): MockSearch | Response {
  const user = signedInUser(request);
  if (user instanceof Response) return user;
  const latest = mockDb.findSearch(Number(params.searchId));
  if (!latest || latest.userId !== user.userId) {
    return json(failure('SEARCH404_1', '검색을 찾을 수 없습니다.'), 404);
  }
  if (params.versionNo === undefined) return latest;
  const search = mockDb.findSearch(latest.searchId, Number(params.versionNo));
  return search ?? json(failure('SEARCH404_2', '검색 버전을 찾을 수 없습니다.'), 404);
}

const IN_PROGRESS = json.bind(
  null,
  failure('SEARCH409_1', '이미 진행 중인 검색이 있습니다. 끝나거나 취소한 뒤 다시 시작해 주세요.'),
  409,
);

/** 조합 바꾸기 본문: 숫자 id 만 받는다 */
function selectionFrom(body: unknown): MockSelection | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const ids = b.addonIds ?? [];
  if (typeof b.flightOfferId !== 'number' || typeof b.stayOfferId !== 'number') return null;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'number')) return null;
  return { flightOfferId: b.flightOfferId, stayOfferId: b.stayOfferId, addonIds: ids as number[] };
}

/** 장소 수정 요청 최대 길이 */
const PLACE_REQUEST_MAX = 300;

/** 장소 추천을 새로 만드는 데 걸리는 시간. 실제로는 10~30초, 목은 화면에서 기다리는 모습이 보일 만큼만 */
const PLACES_MS = import.meta.env.MODE === 'test' ? 200 : 2500;

/** 여행 문서 에러 응답 (백엔드 DocumentErrorCode 와 같은 상태 · 문구) */
function documentFailure(code: keyof typeof DOCUMENT_ERRORS): Response {
  const [status, message] = DOCUMENT_ERRORS[code];
  return json(failure(code, message), status);
}

/** 지금 취소할 수 있는 내 주문과 환불 견적. 취소할 수 없으면 그 까닭 */
function cancellationOf(request: Request, user: MockUser, checkoutId: unknown) {
  const order = ownCheckout(user, checkoutId);
  if (order instanceof Response) return order;
  const now = Date.now();
  if (checkoutProgressOf(order, now).status !== 'COMPLETED')
    return checkoutFailure('CHECKOUT409_1');
  if (departed(order, now)) return checkoutFailure('CHECKOUT409_7');
  const scenario =
    parseCancelScenario(new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM)) ??
    order.cancelScenario;
  if (scenario === 'cancelRefundOff') return checkoutFailure('CHECKOUT503_2');
  return { order, scenario, quote: cancellationQuoteOf(order, scenario) };
}

/** 주소의 여행(예약이 끝난 내 주문). 없거나 남의 여행이면 TRIP404_1 */
function ownTrip(request: Request, tripId: unknown) {
  const user = signedInUser(request);
  if (user instanceof Response) return user;
  const order = mockDb.findCheckout(Number(tripId));
  const trip = order?.userId === user.userId ? tripSummaryOf(order, Date.now()) : null;
  if (!order || !trip) return json(failure('TRIP404_1', '여행을 찾을 수 없습니다.'), 404);
  return { order, trip };
}

/** 이 검색의 장소 시나리오. 주소의 mockScenario 가 먼저, 없으면 검색을 시작할 때의 시나리오 */
function placeScenarioOf(request: Request, search: MockSearch) {
  const scenario =
    parseSearchScenario(new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM)) ??
    search.scenario;
  return scenario && scenario in PLACE_SCENARIO_ERRORS
    ? (scenario as keyof typeof PLACE_SCENARIO_ERRORS)
    : undefined;
}

/** 최근 검색을 한 번에 가져올 건수 (백엔드 SearchController.recent 와 같은 범위) */
const RECENT_LIMIT = { default: 5, min: 1, max: 20 };

const NO_COMBINATION = json.bind(
  null,
  failure('COMBINATION404_1', '선택한 조합이 없습니다. 검색이 끝난 뒤 다시 확인해 주세요.'),
  404,
);

const COMBINATION_ERRORS = {
  COMBINATION400_1: '선택할 수 없는 항공권입니다.',
  COMBINATION400_2: '이 항공권과 함께 고를 수 없는 숙소입니다.',
  COMBINATION400_3: '고를 수 없는 추가 선택입니다.',
} as const;

export function createHandlers({ searchScenario }: { searchScenario?: SearchScenario } = {}) {
  return [
    // ── 로그인 (백엔드 AuthController 와 같은 규칙) ──
    http.post(api('/auth/google'), async ({ request }) => {
      const body = (await request.json().catch(() => null)) as { idToken?: string } | null;
      if (!body?.idToken?.trim()) {
        return json(
          failure('COMMON400_1', '입력값이 올바르지 않습니다.', { idToken: '공백일 수 없습니다' }),
          400,
        );
      }
      const account = accountFromIdToken(body.idToken);
      if (!account) return json(failure('AUTH401_1', 'Google 인증 정보가 올바르지 않습니다.'), 401);
      if (!account.emailVerified) {
        return json(failure('AUTH401_2', 'Google 계정 이메일이 인증되지 않았습니다.'), 401);
      }
      await delay();
      const { user, newUser } = mockDb.signIn(account);
      return json(ok({ tokens: issueTokens(user), user: me(user), newUser }));
    }),

    http.post(api('/auth/refresh'), async ({ request }) => {
      const body = (await request.json().catch(() => null)) as { refreshToken?: string } | null;
      const token = body?.refreshToken ?? '';
      const read = readRefreshToken(token);
      const user = read ? mockDb.findUser(read.userId) : undefined;
      // 모르는 토큰이거나 이미 쓴(폐기된) 토큰. 탈퇴하면 그 회원의 토큰은 모두 폐기된다. 백엔드처럼 만료보다 먼저 본다
      if (!read || !user || user.withdrawnAt || mockDb.refreshTokenUsed(token)) {
        return json(failure('AUTH401_3', 'refresh token이 올바르지 않습니다.'), 401);
      }
      // 세션 만료: 오래 쓰지 않아 토큰이 만료됐거나, 세션 절대 만료가 지났거나 곧 지난다.
      // 만료로 거절한 토큰은 쓴 것으로 치지 않는다 (다시 보내도 같은 답이다)
      const now = Date.now();
      if (read.expiresAt <= now || read.sessionEndsAt - now < ROTATE_MIN_S * 1000) {
        return json(failure('AUTH401_4', '세션이 만료되었습니다. 다시 로그인해 주세요.'), 401);
      }
      mockDb.useRefreshToken(token);
      return json(ok(issueTokens(user, read.sessionEndsAt)));
    }),

    http.post(api('/auth/logout'), async ({ request }) => {
      const body = (await request.json().catch(() => null)) as { refreshToken?: string } | null;
      if (body?.refreshToken) mockDb.useRefreshToken(body.refreshToken);
      return json(ok());
    }),

    http.get(api('/users/me'), ({ request }) => {
      const user = signedInUser(request);
      return user instanceof Response ? user : json(ok(me(user)));
    }),

    // 회원 정보 입력 · 수정 (백엔드 UserController.updateProfile 과 같은 검사 · 문구)
    http.put(api('/users/me/profile'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const read = readProfile(await request.json().catch(() => null));
      if (isProfileErrors(read)) return INVALID_INPUT(read);
      if (read.birthYear > Number(seoulDate(Date.now()).slice(0, 4))) {
        return json(failure('USER400_1', '출생 연도가 올바르지 않습니다.'), 400);
      }
      await delay();
      // 기다리는 사이 탈퇴했으면 지운 개인정보를 다시 저장하지 않는다 (백엔드는 회원 행을 잠가 탈퇴와 한 줄로 세운다)
      if (mockDb.findUser(user.userId)?.withdrawnAt) {
        return json(failure('USER401_1', '탈퇴한 계정입니다.'), 401);
      }
      const saved = mockDb.updateProfile(user.userId, read);
      return saved
        ? json(ok(me(saved)))
        : json(failure('USER404_1', '사용자를 찾을 수 없습니다.'), 404);
    }),

    // 회원 탈퇴 (백엔드 UserController.withdraw). 패스키가 있으면 재확인 토큰(USER_WITHDRAW)이 있어야 한다.
    // 패스키가 없으면 헤더 없이 통과한다(첫 패스키 등록처럼 "최근 로그인" 관문은 늘 통과. PASSKEY403_6 은 테스트에서 덮어써서 낸다)
    http.delete(api('/users/me'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      if (mockDb.passkeysOf(user.userId).length > 0 || request.headers.get('X-Step-Up-Token')) {
        const denied = consumeStepUp(request, user, 'USER_WITHDRAW');
        if (denied) return denied;
      }
      mockDb.withdrawUser(user.userId);
      return json(ok());
    }),

    http.get(api('/terms'), ({ request }) => {
      const user = signedInUser(request);
      return user instanceof Response ? user : json(ok(TERMS));
    }),

    // ── 여행자(탑승객 · 투숙객). 백엔드 TravelerController 와 같은 검사 순서 · 코드 · 문구 ──
    http.get(api('/travelers'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      return json(
        ok({
          maxCount: TRAVELER_LIMIT,
          travelers: mockDb.travelersOf(user.userId).map(travelerView),
        }),
      );
    }),

    http.post(api('/travelers'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      const profile = readTraveler(body);
      const passport = body?.passport == null ? null : readPassport(body.passport, 'passport.');
      const errors = {
        ...('errors' in profile ? profile.errors : {}),
        ...(passport && 'errors' in passport ? passport.errors : {}),
      };
      if (Object.keys(errors).length > 0 || !('ok' in profile)) return INVALID_INPUT(errors);
      const pp = passport && 'ok' in passport ? passport.ok : null;
      const range = rangeError(profile.ok.birthDate, pp?.expiresOn ?? null);
      if (range) return travelerFailure(range);
      const mine = mockDb.travelersOf(user.userId);
      // 백엔드처럼 인원 한도를 본인 중복보다 먼저 본다
      if (mine.length >= TRAVELER_LIMIT) return travelerFailure('TRAVELER409_2');
      if (profile.ok.self && mine.some((t) => t.self)) return travelerFailure('TRAVELER409_1');
      const added = mockDb.addTraveler({ userId: user.userId, ...profile.ok, passport: pp });
      return json(created(travelerView(added)), 201);
    }),

    http.put(api('/travelers/:travelerId'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const found = ownTraveler(user, params.travelerId);
      if (found instanceof Response) return found;
      const profile = readTraveler(await request.json().catch(() => null));
      if ('errors' in profile) return INVALID_INPUT(profile.errors);
      const range = rangeError(profile.ok.birthDate, null);
      if (range) return travelerFailure(range);
      const otherSelf = mockDb
        .travelersOf(user.userId)
        .some((t) => t.self && t.travelerId !== found.travelerId);
      if (profile.ok.self && otherSelf) return travelerFailure('TRAVELER409_1');
      return json(ok(travelerView(mockDb.updateTraveler(found.travelerId, profile.ok)!)));
    }),

    http.put(api('/travelers/:travelerId/passport'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const found = ownTraveler(user, params.travelerId);
      if (found instanceof Response) return found;
      const passport = readPassport(await request.json().catch(() => null));
      if ('errors' in passport) return INVALID_INPUT(passport.errors);
      const range = rangeError(null, passport.ok.expiresOn);
      if (range) return travelerFailure(range);
      return json(
        ok(travelerView(mockDb.updateTraveler(found.travelerId, { passport: passport.ok })!)),
      );
    }),

    http.delete(api('/travelers/:travelerId/passport'), ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const found = ownTraveler(user, params.travelerId);
      if (found instanceof Response) return found;
      return json(ok(travelerView(mockDb.updateTraveler(found.travelerId, { passport: null })!)));
    }),

    http.delete(api('/travelers/:travelerId'), ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const found = ownTraveler(user, params.travelerId);
      if (found instanceof Response) return found;
      mockDb.deleteTraveler(found.travelerId);
      return json(ok());
    }),

    // ── 패스키 · 재확인(step-up). 코드 · 상태 · 응답 모양은 백엔드 계약과 같다 ──
    // 서명은 검증하지 않는다(clientDataJSON 의 challenge · type 만 본다). 첫 패스키 등록의 "최근 로그인" 관문은 늘 통과한다.
    // PASSKEY403_4 · PASSKEY503_1 · PASSKEY503_2 와 등록할 때의 PAYMENT502_1 · PAYMENT504_1(예전 카드를 지우지 못함)은
    // 테스트에서 server.use(...) 로 덮어써서 낸다.
    http.get(api('/passkeys'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      return json(ok({ passkeys: mockDb.passkeysOf(user.userId).map(passkeyView) }));
    }),

    http.post(api('/passkeys/registration/options'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const mine = mockDb.passkeysOf(user.userId);
      if (mine.length >= PASSKEY_LIMIT) return passkeyFailure('PASSKEY409_2');
      // 패스키가 이미 있으면 재확인 토큰이 있어야 한다. 0개면 헤더를 보지 않는다
      if (mine.length > 0) {
        const denied = consumeStepUp(request, user, 'PASSKEY_REGISTER');
        if (denied) return denied;
      }
      const challenge = randomBase64Url();
      mockDb.saveChallenge('registration', user.userId, {
        challenge,
        expiresAt: Date.now() + CHALLENGE_TTL_S * 1000,
        first: mine.length === 0,
      });
      return json(
        ok({
          publicKey: registrationOptions(user, challenge, mine),
          expiresIn: CHALLENGE_TTL_S,
        }),
      );
    }),

    http.post(api('/passkeys/registration/verify'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const credential = await credentialFrom(request);
      if (!credential) return INVALID_INPUT({ credential: '널이어서는 안됩니다' });
      // 모양이 틀린 요청은 백엔드처럼 challenge 를 소모하지 않는다 (진행 중인 challenge 가 없어도 PASSKEY400_2 다)
      if (!credentialShaped(credential)) return passkeyFailure('PASSKEY400_2');
      // 그 뒤로는 verify 를 한 번 부르면 성공하든 실패하든 그 challenge 는 끝이다
      const saved = mockDb.takeChallenge('registration', user.userId);
      if (!saved || saved.expiresAt <= Date.now()) return passkeyFailure('PASSKEY400_1');
      const read = readCredential(credential);
      if (!read || read.type !== 'webauthn.create' || read.challenge !== saved.challenge) {
        return passkeyFailure('PASSKEY400_2');
      }
      if (mockDb.findPasskeyByCredential(read.id)) return passkeyFailure('PASSKEY409_1');
      const mine = mockDb.passkeysOf(user.userId);
      if (mine.length >= PASSKEY_LIMIT) return passkeyFailure('PASSKEY409_2');
      // 시작한 뒤 패스키가 생겼거나 모두 없어졌으면 처음부터 다시 해야 한다
      if (saved.first !== (mine.length === 0)) return passkeyFailure('PASSKEY400_1');
      // 패스키가 하나도 없던 회원이면 남아 있던 카드를 지우고 결제 권한을 폐기한 뒤 등록한다
      if (mine.length === 0) removeOldCards(user.userId, Date.now());
      const added = mockDb.addPasskey({
        userId: user.userId,
        credentialId: read.id,
        transports: read.transports,
        backedUp: read.backedUp,
      });
      return json(created(passkeyView(added)), 201);
    }),

    // 패스키 초기화 (백엔드 PasskeyResetService). "최근 로그인" 관문(PASSKEY403_7)과 메일 실패(PASSKEY503_4)는 테스트에서 덮어써서 낸다
    http.get(api('/passkeys/reset'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      return json(ok(resetView(request, user)));
    }),

    http.post(api('/passkeys/reset'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      if (!resetView(request, user).available) return passkeyFailure('PASSKEY503_3');
      if (mockDb.passkeysOf(user.userId).length === 0) return passkeyFailure('PASSKEY403_1');
      const now = Date.now();
      if (!mockDb.openPasskeyReset(user.userId, now)) {
        const today = mockDb
          .passkeyResetsOf(user.userId)
          .filter((r) => r.requestedAt > now - 86_400_000);
        if (today.length >= RESETS_PER_DAY) return passkeyFailure('PASSKEY429_1');
        const availableAt = now + RESET_WAIT_MS;
        mockDb.addPasskeyReset({
          userId: user.userId,
          requestedAt: now,
          availableAt,
          expiresAt: availableAt + RESET_WINDOW_MS,
        });
        noteReset(user, 'PASSKEY_RESET_REQUESTED', now);
      }
      return json(ok(resetView(request, user)));
    }),

    http.delete(api('/passkeys/reset'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      mockDb.closePasskeyReset(user.userId);
      return json(ok(resetView(request, user)));
    }),

    http.post(api('/passkeys/reset/complete'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      const now = Date.now();
      const { userId } = user;
      const reset = mockDb.openPasskeyReset(userId, now);
      if (!reset) return passkeyFailure('PASSKEY404_2');
      if (reset.availableAt > now) return passkeyFailure('PASSKEY409_3');
      removeOldCards(userId, now);
      for (const p of mockDb.passkeysOf(userId)) mockDb.deletePasskey(p.passkeyId);
      mockDb.closePasskeyReset(userId);
      noteReset(user, 'PASSKEY_RESET_COMPLETED', now);
      return json(ok());
    }),

    http.delete(api('/passkeys/:passkeyId'), ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const targetId = String(params.passkeyId);
      const denied = consumeStepUp(request, user, 'PASSKEY_DELETE', targetId);
      if (denied) return denied;
      const target = mockDb.findPasskey(Number(targetId));
      if (!target || target.userId !== user.userId) return passkeyFailure('PASSKEY404_1');
      mockDb.deletePasskey(target.passkeyId);
      return json(ok());
    }),

    http.post(api('/step-up/options'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const body = (await request.json().catch(() => null)) as {
        action?: unknown;
        targetId?: unknown;
      } | null;
      if (!body) return json(failure('COMMON400', '잘못된 요청입니다.'), 400);
      const action = typeof body.action === 'string' ? body.action : '';
      const needsTarget = STEP_UP_ACTIONS[action];
      if (needsTarget === undefined) return INVALID_INPUT({ action: '널이어서는 안됩니다' });
      // targetId 는 대상이 있는 동작(결제수단 삭제 · 패스키 삭제)에만, 십진 표기로 넣는다
      const targetId = body.targetId ?? undefined;
      const targetOk = needsTarget
        ? typeof targetId === 'string' && TARGET_ID.test(targetId)
        : targetId === undefined;
      if (!targetOk) return INVALID_INPUT({ targetId: '형식이 올바르지 않습니다' });
      const target = targetId as string | undefined;

      const mine = mockDb.passkeysOf(user.userId);
      if (mine.length === 0) return passkeyFailure('PASSKEY403_1');
      let allow = mine;
      if (action === 'PASSKEY_DELETE') {
        const doomed = mine.find((p) => String(p.passkeyId) === target);
        if (!doomed) return passkeyFailure('PASSKEY404_1');
        // 그 삭제를 승인할 수 있는 패스키만 고르게 한다 (삭제 대상 자신은 늘 들어간다)
        allow = mine.filter((p) => canApproveDelete(p, doomed));
      }
      const challenge = randomBase64Url();
      mockDb.saveChallenge('step-up', user.userId, {
        challenge,
        expiresAt: Date.now() + CHALLENGE_TTL_S * 1000,
        action,
        targetId: target,
      });
      return json(
        ok({ publicKey: assertionOptions(challenge, allow), expiresIn: CHALLENGE_TTL_S }),
      );
    }),

    http.post(api('/step-up/verify'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const credential = await credentialFrom(request);
      if (!credential) return INVALID_INPUT({ credential: '널이어서는 안됩니다' });
      // 모양이 틀린 요청은 백엔드처럼 challenge 를 소모하지 않는다
      if (!credentialShaped(credential)) return passkeyFailure('PASSKEY400_2');
      const saved = mockDb.takeChallenge('step-up', user.userId);
      if (!saved?.action || saved.expiresAt <= Date.now()) return passkeyFailure('PASSKEY400_1');
      const read = readCredential(credential);
      if (!read || read.type !== 'webauthn.get' || read.challenge !== saved.challenge) {
        return passkeyFailure('PASSKEY400_2');
      }
      const used = mockDb.findPasskeyByCredential(read.id);
      if (!used || used.userId !== user.userId) return passkeyFailure('PASSKEY400_2');
      // 인증은 됐다. 백엔드처럼 아래의 삭제 승인 검사에서 거절되더라도 쓴 시각은 남긴다
      mockDb.touchPasskey(used.passkeyId);
      if (saved.action === 'PASSKEY_DELETE') {
        const doomed = mockDb.findPasskey(Number(saved.targetId));
        if (!doomed || doomed.userId !== user.userId) return passkeyFailure('PASSKEY404_1');
        if (!canApproveDelete(used, doomed)) return passkeyFailure('PASSKEY403_5');
      }
      const stepUpToken = randomBase64Url();
      mockDb.saveStepUpGrant(stepUpToken, {
        userId: user.userId,
        action: saved.action,
        targetId: saved.targetId,
        passkeyId: used.passkeyId,
        expiresAt: Date.now() + STEP_UP_TTL_S * 1000,
      });
      return json(ok({ stepUpToken, expiresIn: STEP_UP_TTL_S }));
    }),

    // ── 결제수단. 카드는 등록 API 로만 생기므로 처음에는 빈 목록이다 ──
    http.get(api('/payment-methods'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      return json(
        ok({
          customerKey: customerKeyOf(user.userId),
          paymentMethods: mockDb.paymentMethodsOf(user.userId).map((card) => ({
            ...paymentMethodView(card),
            linkedToMandate: mockDb.cardLinked(card, Date.now()),
          })),
        }),
      );
    }),

    // 등록. 백엔드처럼 본문 → 재확인 → 고객 키 → PG 순서로 검사한다 (본문이 틀리면 재확인 토큰을 쓰지 않는다)
    http.post(api('/payment-methods'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const body: unknown = await request.json().catch(() => null);
      const errors = registerBodyErrors(body);
      if (errors) return INVALID_INPUT(errors);
      const denied = consumeStepUp(request, user, 'PAYMENT_METHOD_REGISTER');
      if (denied) return denied;
      const { authKey, customerKey } = body as Schemas['RegisterPaymentMethodBody'];
      if (customerKey !== customerKeyOf(user.userId)) return paymentFailure('PAYMENT400_1');
      await delay();
      const rejected = pgFailureOf(authKey);
      if (rejected) return paymentFailure(rejected);
      if (mockDb.authKeyUsed(authKey)) return paymentFailure('PAYMENT422_3');
      const added = mockDb.addPaymentMethod({ userId: user.userId, authKey, ...cardOf(authKey) });
      return json(created(paymentMethodView(added)), 201);
    }),

    // 삭제. 백엔드처럼 재확인 → 내 카드인지 → 결제 권한 연결 순서로 검사한다
    http.delete(api('/payment-methods/:paymentMethodId'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const targetId = String(params.paymentMethodId);
      const denied = consumeStepUp(request, user, 'PAYMENT_METHOD_DELETE', targetId);
      if (denied) return denied;
      await delay();
      const target = mockDb
        .paymentMethodsOf(user.userId)
        .find((m) => m.paymentMethodId === Number(targetId));
      if (!target) return paymentFailure('PAYMENT404_2');
      if (mockDb.cardLinked(target, Date.now())) return paymentFailure('PAYMENT409_1');
      mockDb.deletePaymentMethod(target.paymentMethodId);
      return json(ok());
    }),

    // 결제 권한 서명 준비. 백엔드처럼 본문 → 내 카드인지 → 유효기간 → 패스키 순서로 검사한다
    http.post(api('/mandates/signing-options'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const raw: unknown = await request.json().catch(() => null);
      if (!signingBodyReadable(raw)) return json(failure('COMMON400', '잘못된 요청입니다.'), 400);
      const errors = signingBodyErrors(raw);
      if (errors) return INVALID_INPUT(errors);
      const body = raw as Schemas['MandateSigningBody'];
      const card = mockDb
        .paymentMethodsOf(user.userId)
        .find((m) => m.paymentMethodId === body.paymentMethodId);
      if (!card) return paymentFailure('PAYMENT404_2');
      const now = Date.now();
      const validity = validityOf(body, now);
      if (!validity) return mandateFailure('MANDATE400_1');
      const mine = mockDb.passkeysOf(user.userId);
      if (mine.length === 0) return passkeyFailure('PASSKEY403_1');

      const signingRequestId = newSigningRequestId();
      const { paymentMethodId } = card;
      const document = documentOf(user, card, body, validity);
      const signedPayload = signedPayloadOf(
        {
          signingRequestId,
          userId: user.userId,
          paymentMethodId,
          issuedAt: new Date(now).toISOString(),
        },
        document,
      );
      const challenge = await challengeOf(signedPayload);
      const expiresAt = now + SIGNING_TTL_S * 1000;
      mockDb.saveSigningRequest(user.userId, {
        signingRequestId,
        paymentMethodId,
        termType: body.termType,
        document,
        signedPayload,
        challenge,
        expiresAt,
      });
      return json(
        ok({
          signingRequestId,
          document,
          signedPayload,
          publicKey: assertionOptions(challenge, mine),
          expiresAt: new Date(expiresAt).toISOString(),
        }),
      );
    }),

    // 내 결제 권한. 유효한 권한이 없으면(미등록 · 만료 · 폐기) registered 가 false 다
    http.get(api('/mandates/me'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const now = Date.now();
      const mandate = mockDb.activeMandateOf(user.userId, now);
      return json(
        ok(
          mandate
            ? { registered: true, mandate: mandateView(mandate, now) }
            : { registered: false, mandate: null },
        ),
      );
    }),

    // 결제 권한 폐기. 권한을 줄이는 동작이라 패스키 재확인은 받지 않는다
    http.delete(api('/mandates/:mandateId'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      const revoked = mockDb.revokeMandate(user.userId, Number(params.mandateId), Date.now());
      if (revoked === 'NOT_FOUND') return mandateFailure('MANDATE404_1');
      if (revoked === 'CLOSED') return mandateFailure('MANDATE409_1');
      const { mandateId, status, revokedAt } = revoked;
      return json(ok({ mandateId, status, revokedAt }));
    }),

    // 권한 증명서. 폐기 · 만료된 권한도 준다. 없거나 남의 권한이면 MANDATE404_1 (/mandates/me 뒤에 둔다)
    http.get(api('/mandates/:mandateId'), ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const mandateId = Number(params.mandateId);
      const mandate = mockDb.mandatesOf(user.userId).find((m) => m.mandateId === mandateId);
      if (!mandate) return mandateFailure('MANDATE404_1');
      return json(
        ok({
          ...mandateView(mandate, Date.now()),
          // 패스키에 기기 이름을 저장하지 않아 백엔드도 지금은 항상 null 이다
          passkeyDeviceName: null,
          signedPayload: mandate.signedPayload,
        }),
      );
    }),

    // 결제 권한 등록. 백엔드처럼 본문 → credential 모양 → 서명 요청 → 유효기간 → 서명 → 카드 순서로 검사한다.
    // 서명 요청은 꺼내는 순간 지우므로 뒤의 검사에서 걸려도 다시 쓸 수 없다. 서명 준비와 같은 로그인 세션인지는 보지 않는다.
    // MANDATE500_1 · MANDATE503_1 은 테스트에서 server.use(...) 로 덮어써서 낸다.
    http.post(api('/mandates'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const raw: unknown = await request.json().catch(() => null);
      if (raw === null) return json(failure('COMMON400', '잘못된 요청입니다.'), 400);
      const errors = registerMandateBodyErrors(raw);
      if (errors) return INVALID_INPUT(errors);
      const { signingRequestId, credential } = raw as Schemas['RegisterMandateBody'];
      if (!credentialShaped(credential)) return mandateFailure('MANDATE400_2');
      await delay();

      const now = Date.now();
      const signing = mockDb.takeSigningRequest(user.userId);
      if (!signing || signing.signingRequestId !== signingRequestId || signing.expiresAt <= now) {
        return mandateFailure('MANDATE410_1');
      }
      // 서명 준비 뒤에 자정이 지났을 수 있다
      if (signing.document.validUntil < seoulDate(now)) return mandateFailure('MANDATE400_1');
      const read = readCredential(credential);
      const signer = read && mockDb.findPasskeyByCredential(read.id);
      const signed = read?.type === 'webauthn.get' && read.challenge === signing.challenge;
      if (!signed || signer?.userId !== user.userId) return mandateFailure('MANDATE400_2');
      mockDb.touchPasskey(signer.passkeyId);
      const { paymentMethodId, termType, document, signedPayload } = signing;
      const cards = mockDb.paymentMethodsOf(user.userId);
      if (!cards.some((m) => m.paymentMethodId === paymentMethodId)) {
        return paymentFailure('PAYMENT404_2');
      }
      const added = mockDb.addMandate(
        { userId: user.userId, paymentMethodId, termType, document, signedPayload },
        now,
      );
      return json(created(mandateView(added, now)), 201);
    }),

    // ── 주문(결제). 백엔드 CheckoutDraftService · CheckoutService 와 같은 검사 순서다 ──
    // CHECKOUT503_1 · MERCHANT502_1 등은 테스트에서 server.use(...) 로 덮어써서 낸다.
    http.post(api('/checkouts'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const raw: unknown = await request.json().catch(() => null);
      if (checkoutBodyUnreadable(raw)) return json(failure('COMMON400', '잘못된 요청입니다.'), 400);
      const errors = checkoutBodyErrors(raw);
      if (errors) return INVALID_INPUT(errors);
      // 직접 결제하려는 것이라 자동 결제부터 멈춘다. 초안을 만들지 못해도 멈춘 채다
      stopAutoPayments(user.userId, 'DIRECT_PAYMENT');
      const { searchId, versionNo, travelerIds } = raw as Schemas['CreateCheckoutBody'];
      const search = ownSearch(request, {
        searchId: String(searchId),
        versionNo: String(versionNo),
      });
      if (search instanceof Response) return search;
      await delay();
      const now = Date.now();
      const combination = combinationOf(search, now);
      if (!combination) return NO_COMBINATION();
      const travelers = [];
      for (const id of travelerIds) {
        const found = ownTraveler(user, id);
        if (found instanceof Response) return found;
        travelers.push(found);
      }
      if (travelers.length !== combination.flight.passengerCount) {
        return checkoutFailure('CHECKOUT400_2');
      }
      if (travelers.some((t) => !t.passport)) return checkoutFailure('CHECKOUT400_3');
      const mandate = mockDb.activeMandateOf(user.userId, now);
      const card = mandate?.document ?? { cardCompany: '', cardLast4: '' };
      const trip = tripOf(search, combination, card, now);
      const endsOn = trip.flight.inbound?.arrivingAt.slice(0, 10) ?? trip.stay.checkOut;
      if (travelers.some((t) => passportExpiresBefore(t, endsOn))) {
        return checkoutFailure('CHECKOUT400_4');
      }
      const used = usedThisMonth(mockDb.checkoutsOf(user.userId), now);
      // 판매자에게 묻기 전에 검색 금액으로 한 번, 견적을 받은 뒤 확정한 금액으로 한 번 더 본다
      const searched = combination.flightAmount + combination.stayAmount;
      const early = mandateRefusal(mandate, searched, used);
      if (early) return mandateFailure(early);
      const scenario = parseCheckoutScenario(
        new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM),
      );
      if (scenario === 'paySoldOut') return checkoutFailure('MERCHANT409_1');
      if (scenario === 'payFareExpired') return checkoutFailure('MERCHANT404_1');
      if (scenario === 'payNotBookable') return checkoutFailure('MERCHANT422_2');
      const quote = quoteOf(combination, scenario, now);
      const refused = mandateRefusal(mandate, quote.totalAmount, used);
      if (refused || !mandate) return mandateFailure(refused ?? 'MANDATE404_2');
      const order = mockDb.addCheckout({
        userId: user.userId,
        searchId,
        versionNo,
        ...quote,
        mandateId: mandate.mandateId,
        paymentMethodId: mandate.paymentMethodId,
        trip,
        scenario,
        createdAt: now,
      });
      const draft = draftView(order, mandate, travelers);
      mockDb.keepDraft(draft);
      return json(created(draft), 201);
    }),

    http.post(api('/checkouts/:checkoutId/approve'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const order = ownCheckout(user, params.checkoutId);
      if (order instanceof Response) return order;
      stopAutoPayments(user.userId, 'DIRECT_PAYMENT');
      const now = Date.now();
      if (order.approvedAt !== undefined) return checkoutFailure('CHECKOUT409_1');
      if (order.expiresAt <= now) return checkoutFailure('CHECKOUT409_4');
      const mine = mockDb.checkoutsOf(user.userId);
      const mandate = mockDb.activeMandateOf(user.userId, now);
      const refused = mandateRefusal(mandate, order.totalAmount, usedThisMonth(mine, now));
      if (refused || !mandate) return mandateFailure(refused ?? 'MANDATE404_2');
      if (mandate.mandateId !== order.mandateId) return checkoutFailure('CHECKOUT409_5');
      if (asksPasskey(mandate)) {
        const denied = consumeStepUp(request, user, 'CHECKOUT_APPROVE', String(order.checkoutId));
        if (denied) return denied;
      }
      if (mine.some((o) => checkoutRunning(o, now))) return checkoutFailure('CHECKOUT409_3');
      const approved = mockDb.updateCheckout(order.checkoutId, { approvedAt: now });
      return json(ok(checkoutProgressOf(approved ?? order, now)));
    }),

    http.get(api('/checkouts/:checkoutId'), ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const order = ownCheckout(user, params.checkoutId);
      if (order instanceof Response) return order;
      const progress = checkoutProgressOf(order, Date.now());
      // 승인 전이면 만들 때 준 초안을 그대로 다시 준다 (백엔드 CheckoutDraftService.restore)
      const draft = progress.status === 'DRAFT' ? mockDb.draftOf(order.checkoutId) : undefined;
      return json(ok({ ...progress, draft: draft ?? null }));
    }),

    // ── 예약 취소 (백엔드 CheckoutCancellationService). 견적은 아무것도 바꾸지 않는다 ──
    http.get(api('/checkouts/:checkoutId/cancellation'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      const quoted = cancellationOf(request, user, params.checkoutId);
      return quoted instanceof Response ? quoted : json(ok(quoted.quote));
    }),

    http.post(api('/checkouts/:checkoutId/cancellation'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const body = (await request.json().catch(() => null)) as { refundAmount?: unknown } | null;
      const agreedRefund = body?.refundAmount;
      if (agreedRefund === undefined || agreedRefund === null) {
        return INVALID_INPUT({ refundAmount: '널이어서는 안됩니다' });
      }
      if (typeof agreedRefund !== 'number' || !Number.isInteger(agreedRefund) || agreedRefund < 0) {
        return INVALID_INPUT({ refundAmount: '0 이상이어야 합니다' });
      }
      await delay();
      const quoted = cancellationOf(request, user, params.checkoutId);
      if (quoted instanceof Response) return quoted;
      const { order, scenario } = quoted;
      let { quote } = quoted;
      if (scenario === 'cancelPriceDrop' && !order.feeRaised) {
        const raised = mockDb.updateCheckout(order.checkoutId, { feeRaised: true });
        quote = cancellationQuoteOf(raised ?? order, scenario);
      }
      // 재확인 토큰을 쓰기 전에 금액을 본다
      if (quote.refundAmount < agreedRefund) return checkoutFailure('CHECKOUT409_8');
      const denied = consumeStepUp(request, user, 'BOOKING_CANCEL', String(order.checkoutId));
      if (denied) return denied;
      const now = Date.now();
      const cancellation = {
        requestedAt: now,
        agreedRefund,
        refund: quote.refundAmount,
        scenario,
      };
      const saved = mockDb.updateCheckout(order.checkoutId, { cancellation });
      return json(ok(checkoutProgressOf(saved ?? order, now)));
    }),

    // ── 내 여행. 예약이 끝난 주문에서 만든다 (백엔드 TripService). 여행 번호는 주문 번호와 같다 ──
    http.get(api('/trips'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      return json(ok(myTripsOf(mockDb.checkoutsOf(user.userId), Date.now())));
    }),

    http.get(api('/trips/:tripId'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      const order = mockDb.findCheckout(Number(params.tripId));
      const places = order && mockDb.findPlaces(order.searchId, order.versionNo)?.recommendation;
      const trip = order?.userId === user.userId ? tripDetailOf(order, Date.now(), places) : null;
      return trip ? json(ok(trip)) : json(failure('TRIP404_1', '여행을 찾을 수 없습니다.'), 404);
    }),

    http.get(api('/trips/:tripId/calendar'), async ({ request, params }) => {
      await delay();
      const found = ownTrip(request, params.tripId);
      if (found instanceof Response) return found;
      const { order, trip } = found;
      if (trip.status !== 'CONFIRMED' || !order.trip) {
        return json(failure('TRIP409_1', '예약이 확정된 여행만 캘린더에 담을 수 있습니다.'), 409);
      }
      return new HttpResponse(calendarOf({ summary: trip, ...order.trip }, Date.now()), {
        headers: {
          'Content-Type': 'text/calendar;charset=UTF-8',
          'Content-Disposition': `attachment; filename="${calendarNameOf(trip.orderNo)}"`,
        },
      });
    }),

    // ── 일정 공유 링크 (백엔드 TripShareService). 여행마다 하나이고, 끊으면 token 이 바뀐다 ──
    http.get(api('/trips/:tripId/share'), async ({ request, params }) => {
      await delay();
      const found = ownTrip(request, params.tripId);
      if (found instanceof Response) return found;
      return json(ok({ link: shareLinkOf(found.order, Date.now()) }));
    }),

    http.post(api('/trips/:tripId/share'), async ({ request, params }) => {
      await delay();
      const found = ownTrip(request, params.tripId);
      if (found instanceof Response) return found;
      const { checkoutId, shareToken = randomBase64Url(32) } = found.order;
      if (!shareUntil(found.order, Date.now())) {
        const message = '예약이 확정됐고 끝난 지 7일이 지나지 않은 여행만 공유할 수 있습니다.';
        return json(failure('TRIP409_2', message), 409);
      }
      return json(ok(shareLinkOf(mockDb.updateCheckout(checkoutId, { shareToken })!, Date.now())));
    }),

    http.delete(api('/trips/:tripId/share'), async ({ request, params }) => {
      await delay();
      const found = ownTrip(request, params.tripId);
      if (found instanceof Response) return found;
      mockDb.updateCheckout(found.order.checkoutId, { shareToken: undefined });
      return json(ok(null));
    }),

    // 로그인하지 않아도 된다. 다만 틀린 토큰을 붙여 오면 백엔드처럼 401 이다
    http.get(api('/shared-trips/:token'), async ({ request, params }) => {
      await delay();
      if (request.headers.has('Authorization')) {
        const user = signedInUser(request);
        if (user instanceof Response) return user;
      }
      const trip = sharedTripOf(mockDb.findSharedCheckout(String(params.token)), Date.now());
      return trip
        ? json(ok(trip))
        : json(failure('TRIP404_2', '공유가 끝났거나 없는 일정입니다.'), 404);
    }),

    // ── 자동 결제 (백엔드 AutoPaymentQueryService) ──
    http.get(api('/auto-payments/me'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const now = Date.now();
      const { available, blocked, pending } = autoPaymentReady(request, user, now);
      return json(
        ok({
          serverTime: new Date(now).toISOString(),
          available,
          blocked,
          pending: pending ? autoPaymentView(pending) : null,
        }),
      );
    }),

    // 켤 조건에 서명할 준비. 검색은 시작하지 않는다. AUTOPAY503_2 · CHECKOUT503_1 은 테스트에서 server.use(...) 로 덮어써서 낸다
    http.post(api('/auto-payments/signing-options'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const body = (await request.json().catch(() => null)) as Record<string, string> | null;
      const errors = { ...sentenceErrors(body), ...autoPaymentTermsErrors(body) };
      if (Object.keys(errors).length > 0) return INVALID_INPUT(errors);
      const asked = body as unknown as Schemas['AutoPaymentSigningBody'];
      const refused = autoPaymentRefused(request, user, asked.travelerIds);
      if (refused) return refused;
      const mine = mockDb.passkeysOf(user.userId);
      if (mine.length === 0) return passkeyFailure('PASSKEY403_1');
      const now = Date.now();
      const signing = await newTermsSigning(
        AUTO_PAYMENT_SIGNING,
        user.userId,
        {
          flightSentence: asked.flightSentence.trim(),
          staySentence: asked.staySentence.trim(),
          experienceSentence: asked.experienceSentence.trim(),
          travelerIds: asked.travelerIds,
          maxAmount: mockDb.activeMandateOf(user.userId, now)!.document.perPaymentLimit,
          currency: 'KRW',
          waitMinutes: asked.waitMinutes ?? DEFAULT_WAIT_MINUTES,
        },
        now,
      );
      mockDb.saveTermsSigning('autoPayment', user.userId, signing);
      return json(ok(termsSigningView(signing, mine)));
    }),

    // ── 조건부 자동 결제 (백엔드 PriceWatchRegisterService · PriceWatchService) ──
    http.post(api('/price-watches/signing-options'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const raw: unknown = await request.json().catch(() => null);
      const errors = priceWatchTermsErrors(raw);
      if (Object.keys(errors).length > 0) return INVALID_INPUT(errors);
      const asked = raw as Schemas['PriceWatchSigningBody'];
      const { intervalHours = 12, checkHour = 9, nightPaymentAgreed = false } = asked;
      if (atNight(checkTimesOf(intervalHours, checkHour, 0)) && !nightPaymentAgreed) {
        return autoPaymentFailure('AUTOPAY422_4');
      }
      const source = watchSource(request, asked);
      if (source instanceof Response) return source;
      const terms: Schemas['PriceWatchTerms'] = {
        searchId: asked.searchId,
        versionNo: asked.versionNo,
        destination: source.destination,
        departureDate: source.departureDate,
        returnDate: source.returnDate,
        targetAmount: asked.targetAmount,
        currency: 'KRW',
        deadline: asked.deadline,
        travelerIds: asked.travelerIds,
        intervalHours,
        checkTimes: checkTimesOf(intervalHours, checkHour, CHECK_MINUTE),
        waitMinutes: asked.waitMinutes ?? DEFAULT_WAIT_MINUTES,
        nightPaymentAgreed,
      };
      const refused = priceWatchRefused(request, user, terms, source);
      if (refused) return refused;
      const mine = mockDb.passkeysOf(user.userId);
      if (mine.length === 0) return passkeyFailure('PASSKEY403_1');
      const signing = await newTermsSigning(PRICE_WATCH_SIGNING, user.userId, terms, Date.now());
      mockDb.saveTermsSigning('priceWatch', user.userId, signing);
      return json(ok(termsSigningView(signing, mine)));
    }),

    http.post(api('/price-watches'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const raw: unknown = await request.json().catch(() => null);
      const errors = registerMandateBodyErrors(raw);
      if (errors) return INVALID_INPUT(errors);
      const terms = signedTerms(
        raw as Schemas['RegisterPriceWatchBody'],
        () => mockDb.takeTermsSigning('priceWatch', user.userId),
        (id) => confirmOwnPasskey(user.userId, id),
        Date.now(),
      );
      if (typeof terms === 'string') return autoPaymentFailure(terms);
      const source = watchSource(request, terms);
      if (source instanceof Response) return source;
      const refused = priceWatchRefused(request, user, terms, source);
      if (refused) return refused;
      const now = Date.now();
      const watch = mockDb.addPriceWatch({
        userId: user.userId,
        terms,
        baseAmount: source.baseAmount,
        createdAt: now,
      });
      return json(ok(priceWatchView(watch, now)));
    }),

    http.post(api('/price-watches/:priceWatchId/cancel'), ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const now = Date.now();
      const watch = mockDb
        .priceWatchesOf(user.userId)
        .find((w) => w.priceWatchId === Number(params.priceWatchId));
      if (!watch) return autoPaymentFailure('AUTOPAY404_3');
      const stopped = priceWatchView(watch, now).active ? { ...watch, cancelledAt: now } : watch;
      mockDb.savePriceWatch(stopped);
      return json(ok(priceWatchView(stopped, now)));
    }),

    http.get(api('/price-watches'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const now = Date.now();
      const priceWatches = mockDb
        .priceWatchesOf(user.userId)
        .slice(0, 20)
        .map((w) => priceWatchView(w, now));
      return json(ok({ serverTime: new Date(now).toISOString(), priceWatches }));
    }),

    http.get(api('/searches/:searchId/versions/:versionNo/auto-payment'), ({ request, params }) => {
      const search = ownSearch(request, params);
      if (search instanceof Response) return search;
      const found = mockDb.findAutoPayment(search.searchId, search.versionNo);
      return json(
        ok({
          serverTime: new Date().toISOString(),
          autoPayment: found ? autoPaymentView(found) : null,
        }),
      );
    }),

    // 멈추기. 이미 멈췄거나 결제하지 않고 끝난 것이면 지금 상태를 그대로 준다
    http.post(api('/auto-payments/:autoPaymentId/cancel'), async ({ request, params }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      const now = Date.now();
      settleAutoPayments(user.userId, now);
      const found = mockDb
        .autoPaymentsOf(user.userId)
        .find((p) => p.autoPaymentId === Number(params.autoPaymentId));
      if (!found) return autoPaymentFailure('AUTOPAY404_1');
      if (['PAYING', 'COMPLETED', 'FAILED'].includes(found.status)) {
        return autoPaymentFailure('AUTOPAY409_2');
      }
      const next = stopped(found, 'USER', now);
      mockDb.saveAutoPayment(next);
      return json(
        ok({ serverTime: new Date(now).toISOString(), autoPayment: autoPaymentView(next) }),
      );
    }),

    // 메일 링크로 멈추기. 로그인하지 않아도 된다. 다만 틀린 로그인 토큰을 붙여 오면 백엔드처럼 401 이다
    http.post(api('/auto-payments/cancel-by-token'), async ({ request }) => {
      if (request.headers.has('Authorization')) {
        const user = signedInUser(request);
        if (user instanceof Response) return user;
      }
      const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
      const token = body?.token;
      if (typeof token !== 'string' || !token.trim() || token.length > 100) {
        return INVALID_INPUT({ token: '공백일 수 없습니다' });
      }
      await delay();
      const now = Date.now();
      for (const { userId } of mockDb.everyAutoPayment()) settleAutoPayments(userId, now);
      const found = mockDb.everyAutoPayment().find((p) => stopTokenOf(p) === token);
      if (!found) return autoPaymentFailure('AUTOPAY404_2');
      if (['PAYING', 'COMPLETED', 'FAILED'].includes(found.status)) {
        return autoPaymentFailure('AUTOPAY409_2');
      }
      const next = stopped(found, 'MAIL_LINK', now);
      mockDb.saveAutoPayment(next);
      return json(ok({ status: next.status }));
    }),

    // ── 결제 내역 (백엔드 PaymentHistoryService) ──
    http.get(api('/payments'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      const rows = paymentsOf(mockDb.checkoutsOf(user.userId), Date.now());
      const page = pageOf(request, rows, (r) => r.checkoutId);
      return page instanceof Response ? page : json(ok(page));
    }),

    // ── 알림 (백엔드 NotificationService). 목록을 읽어도 읽음으로 바뀌지 않는다 ──
    http.get(api('/notifications'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      await delay();
      const list = noticesOf(user);
      const page = pageOf(request, list.map(notificationView), (n) => n.notificationId);
      if (page instanceof Response) return page;
      return json(ok({ ...page, unreadCount: unreadIn(list) }));
    }),

    http.get(api('/notifications/unread-count'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      return json(ok({ unreadCount: unreadIn(noticesOf(user)) }));
    }),

    http.post(api('/notifications/read'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const body = (await request.json().catch(() => null)) as { upTo?: unknown } | null;
      const upTo = body?.upTo;
      if (upTo === undefined || upTo === null) {
        return INVALID_INPUT({ upTo: '널이어서는 안됩니다' });
      }
      if (typeof upTo !== 'number' || !Number.isInteger(upTo) || upTo <= 0)
        return INVALID_INPUT({ upTo: '0보다 커야 합니다' });
      noticesOf(user);
      mockDb.readNotifications(user.userId, upTo);
      return json(ok({ unreadCount: unreadIn(noticesOf(user)) }));
    }),

    // ── 여행 문서함 · 예약 확정 메일 (백엔드 DocumentService) ──
    http.get(api('/trips/:tripId/documents'), async ({ request, params }) => {
      await delay();
      const found = ownTrip(request, params.tripId);
      if (found instanceof Response) return found;
      const scenario = new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM);
      return json(ok(documentsOf(found.trip, mailOf(found.order, Date.now(), scenario))));
    }),

    http.get(api('/trips/:tripId/documents/pdf'), async ({ request, params }) => {
      await delay();
      const type = new URL(request.url).searchParams.get('type');
      if (type !== null && !isDocumentType(type)) {
        return json(failure('COMMON400', '잘못된 요청입니다.'), 400);
      }
      const found = ownTrip(request, params.tripId);
      if (found instanceof Response) return found;
      const { trip } = found;
      const types = documentsIn(trip.status);
      if (typeof types === 'string') return documentFailure(types);
      if (type !== null && !types.includes(type)) return documentFailure('DOCUMENT409_3');
      return new HttpResponse(pdfOf(`Trupass mock ${type ?? 'ALL'} ${trip.orderNo}`), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${fileNameOf(trip.orderNo, type)}"`,
          'Cache-Control': 'no-store',
        },
      });
    }),

    http.post(api('/trips/:tripId/documents/mail'), async ({ request, params }) => {
      await delay();
      const found = ownTrip(request, params.tripId);
      if (found instanceof Response) return found;
      const { order, trip } = found;
      const types = documentsIn(trip.status);
      if (typeof types === 'string') return documentFailure(types);
      const now = Date.now();
      const scenario = new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM);
      const last = mailOf(order, now, scenario);
      // 이미 보내는 중이면 새로 넣지 않고, 횟수도 세지 않는다
      if (last?.status === 'PENDING') return json(ok(last));
      if (!canResend(order, now)) return documentFailure('DOCUMENT429_1');
      const saved = mockDb.updateCheckout(order.checkoutId, {
        mailResentAt: [...(order.mailResentAt ?? []), now],
      })!;
      return json(ok(mailOf(saved, now, scenario)));
    }),

    // ── 검색 (계약: 팀 Notion "엔드포인트" DB, B1 · B2). 진행 상태는 시작한 뒤 흐른 시간으로 정한다 ──
    http.post(api('/searches'), async ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const scenario =
        searchScenario ??
        parseSearchScenario(new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM));
      const body = (await request.json().catch(() => null)) as Record<string, string> | null;
      await delay();
      // 여기부터 저장할 때까지 기다리지 않는다: 함께 온 두 요청이 모두 통과하지 않게 한다.
      // 한 사람이 동시에 하나만 돌릴 수 있다
      if (mockDb.searchesOf(user.userId).some((s) => searchRunning(s, Date.now()))) {
        return IN_PROGRESS();
      }
      if (scenario === 'rateLimited') {
        return json(
          failure(
            'SEARCH429_1',
            '오늘 검색할 수 있는 횟수를 모두 썼습니다. 내일 다시 시도해 주세요.',
          ),
          429,
        );
      }
      const asked = (body as { autoPayment?: Schemas['AutoPaymentRequest'] } | null)?.autoPayment;
      const errors = { ...sentenceErrors(body), ...(asked && autoPaymentErrors(asked)) };
      if (Object.keys(errors).length > 0 || !body) {
        return json(failure('COMMON400_1', '입력값이 올바르지 않습니다.', errors), 400);
      }
      let terms: Schemas['AutoPaymentTerms'] | undefined;
      if (asked) {
        // 켤 수 없으면 검색도 시작하지 않는다
        const signed = signedTerms(
          asked,
          () => mockDb.takeTermsSigning('autoPayment', user.userId),
          (id) => confirmOwnPasskey(user.userId, id),
          Date.now(),
        );
        if (typeof signed === 'string') return autoPaymentFailure(signed);
        const same = (['flightSentence', 'staySentence', 'experienceSentence'] as const).every(
          (key) => signed[key] === body[key]!.trim(),
        );
        if (!same) return autoPaymentFailure('AUTOPAY400_1');
        const refused = autoPaymentRefused(request, user, signed.travelerIds);
        if (refused) return refused;
        terms = signed;
      }
      const search = mockDb.createSearch({
        userId: user.userId,
        flightSentence: body.flightSentence!,
        staySentence: body.staySentence!,
        experienceSentence: body.experienceSentence!,
        scenario,
        // 자동 결제를 켠 검색에는 되묻지 않는다
        askBack: (body as { askBack?: unknown }).askBack === true && !asked,
        hasInterests: !!user.profile?.interests.length,
        startedAt: Date.now(),
      });
      const soon = new URL(request.url).searchParams.get(MOCK_SCENARIO_PARAM) === AUTO_PAY_SOON;
      const autoPayment =
        terms &&
        mockDb.addAutoPayment(
          newAutoPayment({
            userId: user.userId,
            searchId: search.searchId,
            versionNo: search.versionNo,
            travelerIds: terms.travelerIds,
            maxAmount: terms.maxAmount,
            createdAt: search.startedAt,
            waitMs: soon ? AUTO_PAY_SOON_MS : terms.waitMinutes * 60_000,
          }),
        );
      const { status, progressStep, startedAt } = progressOf(search, search.startedAt);
      return json(
        ok({
          searchId: search.searchId,
          versionNo: search.versionNo,
          status,
          progressStep,
          startedAt,
          autoPaymentId: autoPayment?.autoPaymentId ?? null,
        }),
      );
    }),

    // 최근 검색 (새 검색 화면). limit 은 1–20, 적지 않으면 5
    http.get(api('/searches'), ({ request }) => {
      const user = signedInUser(request);
      if (user instanceof Response) return user;
      const raw = new URL(request.url).searchParams.get('limit');
      const limit = raw === null ? RECENT_LIMIT.default : Number(raw);
      if (!Number.isInteger(limit) || limit < RECENT_LIMIT.min) {
        return INVALID_INPUT({ limit: `${RECENT_LIMIT.min} 이상이어야 합니다` });
      }
      if (limit > RECENT_LIMIT.max) {
        return INVALID_INPUT({ limit: `${RECENT_LIMIT.max} 이하여야 합니다` });
      }
      return json(ok(recentSearchesOf(mockDb.searchesOf(user.userId), Date.now(), limit)));
    }),

    http.get(api('/searches/:searchId/versions/:versionNo/progress'), ({ request, params }) => {
      const search = ownSearch(request, params);
      return search instanceof Response ? search : json(ok(progressOf(search, Date.now())));
    }),

    // 되묻기 답변. 답을 받으면 같은 버전이 다시 진행 중이 된다
    http.post(
      api('/searches/:searchId/versions/:versionNo/answers'),
      async ({ request, params }) => {
        const search = ownSearch(request, params);
        if (search instanceof Response) return search;
        const body = ((await request.json().catch(() => null)) ??
          {}) as Schemas['AnswerSearchBody'];
        await delay();
        const now = Date.now();
        const { status } = searchPhase(search, now);
        const rejected = (code: AnswerError) =>
          json(failure(code, ANSWER_ERRORS[code]), Number(/\d{3}/.exec(code)![0]));
        if (search.askBack && !search.answeredAt && status === 'FAILED') {
          return rejected('SEARCH410_1');
        }
        if (status !== 'NEEDS_INPUT') return rejected('SEARCH409_3');
        if (mockDb.searchesOf(search.userId).some((s) => searchRunning(s, now))) {
          return IN_PROGRESS();
        }
        const wrong = answerError(body, now);
        if (wrong) return rejected(wrong);
        const next = mockDb.updateSearch(search.searchId, search.versionNo, { answeredAt: now })!;
        const progress = progressOf(next, now);
        return json(
          ok({
            searchId: next.searchId,
            versionNo: next.versionNo,
            status: progress.status,
            progressStep: progress.progressStep,
            startedAt: progress.startedAt,
            autoPaymentId: null,
          }),
        );
      },
    ),

    http.post(
      api('/searches/:searchId/versions/:versionNo/cancel'),
      async ({ request, params }) => {
        const search = ownSearch(request, params);
        if (search instanceof Response) return search;
        const now = Date.now();
        const { status } = searchPhase(search, now);
        if (status !== 'IN_PROGRESS' && status !== 'NEEDS_INPUT') {
          return json(failure('SEARCH409_2', '이미 끝난 검색입니다.'), 409);
        }
        await delay();
        mockDb.updateSearch(search.searchId, search.versionNo, { canceledAt: now });
        return json(
          ok({ searchId: search.searchId, versionNo: search.versionNo, status: 'CANCELED' }),
        );
      },
    ),

    http.get(api('/searches/:searchId/versions/:versionNo/combination'), ({ request, params }) => {
      const search = ownSearch(request, params);
      if (search instanceof Response) return search;
      const combination = combinationOf(search, Date.now());
      return combination
        ? json(ok(combination))
        : json(
            failure(
              'COMBINATION404_1',
              '선택한 조합이 없습니다. 검색이 끝난 뒤 다시 확인해 주세요.',
            ),
            404,
          );
    }),

    // ── 장소 추천: 가장 최근 추천(GET)과 새로 만들기(POST, 오래 걸린다) ──
    http.get(api('/searches/:searchId/versions/:versionNo/places'), ({ request, params }) => {
      const search = ownSearch(request, params);
      if (search instanceof Response) return search;
      const combination = combinationOf(search, Date.now());
      if (!combination) return NO_COMBINATION();
      const saved = mockDb.findPlaces(search.searchId, search.versionNo);
      if (!saved) return json(failure('PLACE404_2', '아직 만든 장소 추천이 없습니다.'), 404);
      const r = saved.recommendation;
      // 추천을 만든 뒤 숙소를 바꿨으면 current 가 false 다
      return json(
        ok({
          ...r,
          hotel: { ...r.hotel, current: r.hotel.stayOfferId === combination.stay.stayOfferId },
        }),
      );
    }),

    http.get(
      api('/searches/:searchId/versions/:versionNo/places/map-info'),
      ({ request, params }) => {
        const search = ownSearch(request, params);
        if (search instanceof Response) return search;
        if (!combinationOf(search, Date.now())) return NO_COMBINATION();
        const saved = mockDb.findPlaces(search.searchId, search.versionNo);
        if (!saved) return json(failure('PLACE404_2', '아직 만든 장소 추천이 없습니다.'), 404);
        return json(ok(placeMapInfoFor(saved.recommendation)));
      },
    ),

    http.post(
      api('/searches/:searchId/versions/:versionNo/places'),
      async ({ request, params }) => {
        const search = ownSearch(request, params);
        if (search instanceof Response) return search;
        const now = Date.now();
        const combination = combinationOf(search, now);
        if (!combination) return NO_COMBINATION();
        const body = (await request.json().catch(() => null)) as {
          revisionRequest?: unknown;
        } | null;
        const text = body?.revisionRequest;
        if (text != null && (typeof text !== 'string' || text.length > PLACE_REQUEST_MAX)) {
          return json(
            failure('COMMON400_1', '입력값이 올바르지 않습니다.', {
              revisionRequest: `크기가 0에서 ${PLACE_REQUEST_MAX} 사이여야 합니다`,
            }),
            400,
          );
        }
        const scenario = placeScenarioOf(request, search);
        if (scenario) {
          const [status, code, message] = PLACE_SCENARIO_ERRORS[scenario];
          return json(failure(code, message), status);
        }
        await delay(PLACES_MS);
        const saved = mockDb.findPlaces(search.searchId, search.versionNo);
        const revisions = [...(saved?.revisions ?? [])];
        if (typeof text === 'string' && text.trim()) revisions.push(text.trim());
        const recommendation = placeRecommendationFor(
          search,
          combination,
          (saved?.recommendation.recommendationNo ?? 0) + 1,
          revisions,
          now,
        );
        if (!recommendation) {
          const [status, code, message] = PLACE_SCENARIO_ERRORS.placesNoCoords;
          return json(failure(code, message), status);
        }
        // 만드는 동안 숙소를 바꿨으면(PUT …/combination) 이 추천은 예전 숙소 기준이다. GET 처럼 current 를 지금 조합으로 정한다
        const latest = combinationOf(
          mockDb.findSearch(search.searchId, search.versionNo) ?? search,
          Date.now(),
        );
        const current = latest?.stay.stayOfferId === recommendation.hotel.stayOfferId;
        const made = { ...recommendation, hotel: { ...recommendation.hotel, current } };
        mockDb.savePlaces(search.searchId, search.versionNo, { recommendation: made, revisions });
        return json(ok(made));
      },
    ),

    // ── 결과 목록 · 조합 바꾸기 · 수정 요청 · 검색 기록 (FE 가 배포본 결과 화면에 맞춰 적은 계약) ──
    http.get(api('/searches/:searchId/versions/:versionNo/offers'), ({ request, params }) => {
      const search = ownSearch(request, params);
      return search instanceof Response ? search : json(ok(offersOf(search, Date.now())));
    }),

    http.put(
      api('/searches/:searchId/versions/:versionNo/combination'),
      async ({ request, params }) => {
        const search = ownSearch(request, params);
        if (search instanceof Response) return search;
        const now = Date.now();
        if (searchPhase(search, now).status !== 'COMPLETED') {
          return json(
            failure('COMBINATION409_1', '검색이 끝난 뒤에 조합을 바꿀 수 있습니다.'),
            409,
          );
        }
        const pick = selectionFrom(await request.json().catch(() => null));
        if (!pick) return json(failure('COMMON400_1', '입력값이 올바르지 않습니다.'), 400);
        const code = selectionError(search, pick);
        if (code) return json(failure(code, COMBINATION_ERRORS[code]), 400);
        await delay(150);
        const before = combinationOf(search, now);
        const saved = mockDb.updateSearch(search.searchId, search.versionNo, {
          selection: pick,
          selectedAt: now,
        });
        const after = combinationOf(saved ?? search, now);
        // 항공권이나 숙소가 바뀌었을 때만 이 검색의 자동 결제를 멈춘다. 같은 조합을 다시 보낸 것은 바꾼 것이 아니다
        if (
          before?.flight.flightOfferId !== after?.flight.flightOfferId ||
          before?.stay.stayOfferId !== after?.stay.stayOfferId
        ) {
          stopAutoPayments(search.userId, 'COMBINATION_CHANGED', search.searchId);
        }
        return json(ok(after));
      },
    ),

    http.get(api('/searches/:searchId/versions'), ({ request, params }) => {
      const latest = ownSearch(request, params);
      if (latest instanceof Response) return latest;
      const now = Date.now();
      return json(ok(mockDb.versionsOf(latest.searchId).map((s) => versionSummaryOf(s, now))));
    }),

    http.post(api('/searches/:searchId/versions'), async ({ request, params }) => {
      const latest = ownSearch(request, params);
      if (latest instanceof Response) return latest;
      if (mockDb.searchesOf(latest.userId).some((s) => searchRunning(s, Date.now()))) {
        return IN_PROGRESS();
      }
      const body = (await request.json().catch(() => null)) as { revisionRequest?: unknown } | null;
      const text = body?.revisionRequest;
      if (typeof text !== 'string' || !text.trim() || text.length > SENTENCE_MAX) {
        return json(
          failure('COMMON400_1', '입력값이 올바르지 않습니다.', {
            revisionRequest:
              typeof text === 'string' && text.trim()
                ? `크기가 0에서 ${SENTENCE_MAX} 사이여야 합니다`
                : '공백일 수 없습니다',
          }),
          400,
        );
      }
      await delay();
      const search = mockDb.reviseSearch(latest.searchId, {
        revisionRequest: text.trim(),
        startedAt: Date.now(),
      });
      if (!search) return json(failure('SEARCH404_1', '검색을 찾을 수 없습니다.'), 404);
      stopAutoPayments(search.userId, 'REVISION_REQUESTED', search.searchId);
      const { status, progressStep, startedAt } = progressOf(search, search.startedAt);
      return json(
        ok({
          searchId: search.searchId,
          versionNo: search.versionNo,
          status,
          progressStep,
          startedAt,
        }),
      );
    }),

    http.get(api('/searches/:searchId/versions/:versionNo'), ({ request, params }) => {
      const search = ownSearch(request, params);
      return search instanceof Response ? search : json(ok(versionOf(search, Date.now())));
    }),
  ];
}

export const handlers = createHandlers();
