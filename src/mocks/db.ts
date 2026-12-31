import type { Schemas } from '@/shared/api/client';
import { seoulDate } from '@/shared/lib/seoulDate';
import { withdrawn, type MockAutoPayment } from './autoPaymentEngine';
import type { MockPriceWatch } from './priceWatchEngine';
import type { MockCheckout } from './fixtures/checkout';
import type { MockNotification } from './fixtures/notifications';
import type { MockPlaces } from './fixtures/places';
import { nextAgreements, type MockProfile, type ProfileInput } from './fixtures/profile';
import type { MockTraveler } from './fixtures/travelers';
import type { MockSearch } from './fixtures/search';

/** Mock 로그인으로 가입한 사람 */
export interface MockUser {
  userId: number;
  sub: string;
  email: string;
  name: string;
  createdAt: string;
  /** 회원 정보. 회원 정보 입력 전(또는 예전에 저장한 사람)이면 없다 */
  profile?: MockProfile;
  /** 탈퇴한 때. 탈퇴하면 Google 계정과의 연결이 끊겨 같은 계정으로 다시 로그인하면 새 회원이 된다 */
  withdrawnAt?: string;
}

/** 브라우저 탭(또는 테스트) 메모리에만 있는 Mock 상태. 새로고침하면 초기화된다. */
/** 이미 쓴 refresh token (한 번만 쓸 수 있다) */
const usedRefreshTokens = new Set<string>();

// 가입한 사람은 새로고침해도 남도록 localStorage 에 둔다 (다시 로그인하면 "이미 가입한 계정"이 되게)
const USERS_KEY = 'tp.mock.users';

function loadUsers(): MockUser[] {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    return raw ? (JSON.parse(raw) as MockUser[]) : [];
  } catch {
    return [];
  }
}

function saveUsers(users: MockUser[]) {
  try {
    localStorage.setItem(USERS_KEY, JSON.stringify(users));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

let users: MockUser[] | null = null;
const allUsers = () => (users ??= loadUsers());

// 검색은 새로고침해도 이어지도록 sessionStorage 에 둔다 (검색 중 화면을 다시 열거나 결과에서 뒤로 갈 때)
const SEARCHES_KEY = 'tp.mock.searches';
let searches: MockSearch[] | null = null;

function loadSearches(): MockSearch[] {
  try {
    const raw = sessionStorage.getItem(SEARCHES_KEY);
    return raw ? (JSON.parse(raw) as MockSearch[]) : [];
  } catch {
    return [];
  }
}

function saveSearches(list: MockSearch[]) {
  try {
    sessionStorage.setItem(SEARCHES_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

const allSearches = () => (searches ??= loadSearches());

// 주문도 새로고침해도 이어지도록 sessionStorage 에 둔다 (결제 진행을 이어 볼 때). 여행자 정보는 주문에 들어 있지 않다
const CHECKOUTS_KEY = 'tp.mock.checkouts';
let checkouts: MockCheckout[] | null = null;

function loadCheckouts(): MockCheckout[] {
  try {
    const raw = sessionStorage.getItem(CHECKOUTS_KEY);
    return raw ? (JSON.parse(raw) as MockCheckout[]) : [];
  } catch {
    return [];
  }
}

function saveCheckouts(list: MockCheckout[]) {
  try {
    sessionStorage.setItem(CHECKOUTS_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

const allCheckouts = () => (checkouts ??= loadCheckouts());

// 승인 전 초안. 여행자 정보가 있어 여행자와 같이 메모리에만 둔다 (브라우저를 새로고침하면 없는 초안이 된다)
const drafts = new Map<number, Schemas['CheckoutDraft']>();

// 알림도 주문과 함께 sessionStorage 에 둔다. 새로고침해도 읽은 것이 다시 새 알림이 되지 않게 한다
const NOTIFICATIONS_KEY = 'tp.mock.notifications';
let notifications: MockNotification[] | null = null;

function loadNotifications(): MockNotification[] {
  try {
    const raw = sessionStorage.getItem(NOTIFICATIONS_KEY);
    return raw ? (JSON.parse(raw) as MockNotification[]) : [];
  } catch {
    return [];
  }
}

function saveNotifications(list: MockNotification[]) {
  try {
    sessionStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

const allNotifications = () => (notifications ??= loadNotifications());

// 자동 결제도 검색 · 주문과 함께 sessionStorage 에 둔다. 여행자는 번호만 남긴다
const AUTO_PAYMENTS_KEY = 'tp.mock.autoPayments';
let autoPayments: MockAutoPayment[] | null = null;

function loadAutoPayments(): MockAutoPayment[] {
  try {
    const raw = sessionStorage.getItem(AUTO_PAYMENTS_KEY);
    return raw ? (JSON.parse(raw) as MockAutoPayment[]) : [];
  } catch {
    return [];
  }
}

function saveAutoPayments(list: MockAutoPayment[]) {
  try {
    sessionStorage.setItem(AUTO_PAYMENTS_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

const allAutoPayments = () => (autoPayments ??= loadAutoPayments());

const PRICE_WATCHES_KEY = 'tp.mock.priceWatches';
let priceWatches: MockPriceWatch[] | null = null;

function loadPriceWatches(): MockPriceWatch[] {
  try {
    const raw = sessionStorage.getItem(PRICE_WATCHES_KEY);
    return raw ? (JSON.parse(raw) as MockPriceWatch[]) : [];
  } catch {
    return [];
  }
}

const allPriceWatches = () => (priceWatches ??= loadPriceWatches());

function savePriceWatches(list: MockPriceWatch[]) {
  priceWatches = list;
  try {
    sessionStorage.setItem(PRICE_WATCHES_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

/** 등록한 패스키. 공개키는 두지 않는다 (Mock 은 서명을 검증하지 않는다) */
export interface MockPasskey {
  passkeyId: number;
  userId: number;
  /** 인증기가 준 credential id (패딩 없는 base64url) */
  credentialId: string;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
  backedUp: boolean;
}

/** 진행 중인 challenge 의 종류. 사용자당 종류별로 하나만 둔다 */
export type MockChallengeKind = 'registration' | 'step-up';

/** 진행 중인 challenge. 재확인이면 무엇을 하려는지(action · targetId)도 함께 둔다 */
export interface MockChallenge {
  challenge: string;
  /** 만료 시각 (ms) */
  expiresAt: number;
  action?: string;
  targetId?: string;
  /** 등록: 패스키가 하나도 없을 때 받았다 (첫 패스키) */
  first?: boolean;
}

/** 재확인 토큰이 묶인 것. 한 번만 쓸 수 있다 */
export interface MockStepUpGrant {
  userId: number;
  action: string;
  targetId?: string;
  /** 인증에 쓴 패스키 */
  passkeyId: number;
  /** 만료 시각 (ms) */
  expiresAt: number;
}

/** 결제 권한 서명 요청. 사용자마다 하나만 두고, 결제 권한을 등록할 때 한 번 꺼내 쓴다 */
export interface MockSigningRequest {
  signingRequestId: string;
  paymentMethodId: number;
  termType: Schemas['MandateTermType'];
  document: Schemas['MandateDocument'];
  signedPayload: string;
  /** 서명할 값 (서명 원문의 SHA-256) */
  challenge: string;
  /** 만료 시각 (ms) */
  expiresAt: number;
}

/** 조건 전체에 받는 서명 요청 (자동 결제를 켤 때). 사용자마다 종류별로 하나만 두고 한 번 꺼내 쓴다 */
export interface MockTermsSigning<T = unknown> {
  signingRequestId: string;
  terms: T;
  signedPayload: string;
  /** 서명할 값 (서명 원문의 SHA-256) */
  challenge: string;
  /** 만료 시각 (ms) */
  expiresAt: number;
}

/** 서명하는 조건의 종류와 그 모양 */
export interface MockSignedTerms {
  autoPayment: Schemas['AutoPaymentTerms'];
  priceWatch: Schemas['PriceWatchTerms'];
}

/** 등록한 결제 권한. 사용자마다 ACTIVE 는 하나다 */
export interface MockMandate {
  mandateId: number;
  userId: number;
  paymentMethodId: number;
  termType: Schemas['MandateTermType'];
  /** 서명한 권한 증명서 */
  document: Schemas['MandateDocument'];
  signedPayload: string;
  /** 유효기간이 지나도 ACTIVE 로 남아 있을 수 있다. 보여 줄 상태는 mandateView 가 정한다 */
  status: Schemas['MandateStatus'];
  signedAt: string;
  revokedAt: string | null;
}

// 패스키도 가입한 사람처럼 새로고침해도 남도록 localStorage 에 둔다
const PASSKEYS_KEY = 'tp.mock.passkeys';
let passkeys: MockPasskey[] | null = null;

function loadPasskeys(): MockPasskey[] {
  try {
    const raw = localStorage.getItem(PASSKEYS_KEY);
    return raw ? (JSON.parse(raw) as MockPasskey[]) : [];
  } catch {
    return [];
  }
}

function savePasskeys(list: MockPasskey[]) {
  try {
    localStorage.setItem(PASSKEYS_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

const allPasskeys = () => (passkeys ??= loadPasskeys());

/** 패스키 초기화 요청. 끝냈거나 취소한 것도 하루에 몇 번 요청했는지 세려고 남긴다 */
export interface MockPasskeyReset {
  userId: number;
  requestedAt: number;
  availableAt: number;
  expiresAt: number;
  open: boolean;
}

const PASSKEY_RESETS_KEY = 'tp.mock.passkeyResets';
let passkeyResets: MockPasskeyReset[] | null = null;

function allPasskeyResets(): MockPasskeyReset[] {
  if (passkeyResets) return passkeyResets;
  try {
    const raw = localStorage.getItem(PASSKEY_RESETS_KEY);
    passkeyResets = raw ? (JSON.parse(raw) as MockPasskeyReset[]) : [];
  } catch {
    passkeyResets = [];
  }
  return passkeyResets;
}

function savePasskeyResets(list: MockPasskeyReset[]) {
  passkeyResets = list;
  try {
    localStorage.setItem(PASSKEY_RESETS_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

// 패스키 번호는 지운 뒤에도 다시 쓰지 않는다 (백엔드의 IDENTITY 와 같다). 마지막으로 붙인 번호를 목록과 따로 둔다:
// 지운 패스키로 받아 둔 재확인 토큰이나 그 번호를 지우겠다고 받은 토큰이, 나중에 등록한 패스키에 통하면 안 된다
const PASSKEY_SEQ_KEY = 'tp.mock.passkeys.seq';
let passkeySeq: number | null = null;

function loadPasskeySeq(): number {
  try {
    const saved = Number(localStorage.getItem(PASSKEY_SEQ_KEY));
    return Number.isSafeInteger(saved) && saved > 0 ? saved : 0;
  } catch {
    return 0;
  }
}

function savePasskeySeq(seq: number) {
  try {
    localStorage.setItem(PASSKEY_SEQ_KEY, String(seq));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

/** 다음 패스키 번호. 지금까지 붙인 가장 큰 번호(저장된 값과 남아 있는 목록 가운데 큰 쪽)의 다음이다 */
function nextPasskeyId(list: MockPasskey[]): number {
  const last = list.reduce(
    (max, p) => Math.max(max, p.passkeyId),
    (passkeySeq ??= loadPasskeySeq()),
  );
  passkeySeq = last + 1;
  savePasskeySeq(passkeySeq);
  return passkeySeq;
}

/** 등록한 카드. 결제 토큰(billing key)은 두지 않는다 */
export interface MockPaymentMethod {
  paymentMethodId: number;
  userId: number;
  cardCompany: string;
  cardType: 'CREDIT' | 'CHECK';
  cardLast4: string;
  expiryMonth: number | null;
  expiryYear: number | null;
  /** 삭제한 카드는 지우지 않고 DELETED 로 둔다 (백엔드와 같다) */
  status: 'ACTIVE' | 'DELETED';
  /** 결제 권한 없이 묶인 카드를 만들 때(테스트) 켠다. 등록한 결제 권한에 묶였는지는 cardLinked 가 본다 */
  linkedToMandate: boolean;
  createdAt: string;
  /** 등록할 때 쓴 카드 등록창의 인증 키. 한 번만 쓸 수 있어서 남겨 둔다 (응답에는 없다) */
  authKey?: string;
}

// 카드도 패스키처럼 새로고침해도 남도록 localStorage 에 둔다
const PAYMENT_METHODS_KEY = 'tp.mock.paymentMethods';
let paymentMethods: MockPaymentMethod[] | null = null;

function loadPaymentMethods(): MockPaymentMethod[] {
  try {
    const raw = localStorage.getItem(PAYMENT_METHODS_KEY);
    return raw ? (JSON.parse(raw) as MockPaymentMethod[]) : [];
  } catch {
    return [];
  }
}

function savePaymentMethods(list: MockPaymentMethod[]) {
  try {
    localStorage.setItem(PAYMENT_METHODS_KEY, JSON.stringify(list));
  } catch {
    // 저장소를 쓸 수 없으면 이 탭에서만 기억한다
  }
}

const allPaymentMethods = () => (paymentMethods ??= loadPaymentMethods());

// 결제 권한도 카드처럼 새로고침해도 남도록 localStorage 에 둔다
const MANDATES_KEY = 'tp.mock.mandates';
let mandates: MockMandate[] | null = null;
/** 메모리의 목록을 저장소에 쓰지 못했다. 그동안은 저장소의 목록이 낡았으므로 메모리의 목록을 버리지 않는다 */
let mandatesUnsaved = false;

/** 저장소의 결제 권한들. 저장소를 읽지 못하면 null */
function loadMandates(): MockMandate[] | null {
  try {
    const raw = localStorage.getItem(MANDATES_KEY);
    return raw ? (JSON.parse(raw) as MockMandate[]) : [];
  } catch {
    return null;
  }
}

function saveMandates(list: MockMandate[]) {
  try {
    localStorage.setItem(MANDATES_KEY, JSON.stringify(list));
    mandatesUnsaved = false;
  } catch {
    // 저장소를 쓸 수 없으면(저장 공간 부족 등) 이 탭에서만 기억한다
    mandatesUnsaved = true;
  }
}

const allMandates = () => (mandates ??= loadMandates() ?? []);

/**
 * 등록하기 직전에 저장소에서 다시 읽는다. 다른 탭이 그사이 등록했어도 그 권한을 폐기하고 번호가 겹치지 않게 한다
 * (다른 탭의 알림(storage 이벤트)은 늦게 온다). 저장소를 읽지 못하거나, 이 탭의 목록을 저장하지 못했으면 이 탭이 기억하는 목록을 쓴다
 */
function latestMandates(): MockMandate[] {
  if (!mandatesUnsaved) mandates = loadMandates() ?? allMandates();
  return allMandates();
}

// 다른 탭이 결제 권한을 바꾸면 다음 조회 때 저장소에서 다시 읽는다 (key 가 null 이면 저장소를 통째로 비웠다)
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if ((e.key === MANDATES_KEY || e.key === null) && !mandatesUnsaved) mandates = null;
  });
}

// 진행 중인 challenge("종류.userId")와 재확인 토큰은 탭 메모리에만 둔다 (둘 다 5분짜리다)
const challenges = new Map<string, MockChallenge>();
const challengeKey = (kind: MockChallengeKind, userId: number) => `${kind}.${userId}`;
const stepUpGrants = new Map<string, MockStepUpGrant>();
// 결제 권한 서명 요청(5분짜리)도 탭 메모리에만 둔다. 열쇠는 userId
const signingRequests = new Map<number, MockSigningRequest>();
const termsSignings = new Map<string, MockTermsSigning>();

// 장소 추천: 검색 한 버전("searchId.versionNo")마다 가장 최근 추천 하나. 탭 메모리에만 둔다
const places = new Map<string, MockPlaces>();
/** 여행자 · 여권은 메모리에만 둔다 (저장소에 남기지 않는다) */
let travelers: MockTraveler[] = [];
let travelerSeq = 0;
const placesKey = (searchId: number, versionNo: number) => `${searchId}.${versionNo}`;

export const mockDb = {
  /** Google 계정(sub)으로 찾고, 없으면 가입시킨다. 백엔드 UserService.loginWithGoogle 과 같다 */
  signIn(account: { sub: string; email: string; name: string }): {
    user: MockUser;
    newUser: boolean;
  } {
    const list = allUsers();
    const found = list.find((u) => u.sub === account.sub && !u.withdrawnAt);
    if (found) return { user: found, newUser: false };
    const user: MockUser = {
      userId: list.reduce((max, u) => Math.max(max, u.userId), 0) + 1,
      sub: account.sub,
      email: account.email,
      name: account.name,
      createdAt: new Date().toISOString(),
    };
    list.push(user);
    saveUsers(list);
    return { user, newUser: true };
  },
  findUser(userId: number) {
    return allUsers().find((u) => u.userId === userId);
  },
  /** 회원 정보 입력 · 수정. 약관은 이번에 동의한 것으로 맞춘다(같은 판은 동의 시각을 그대로 둔다) */
  updateProfile(userId: number, input: ProfileInput): MockUser | undefined {
    const list = allUsers();
    const user = list.find((u) => u.userId === userId);
    if (!user) return undefined;
    const now = new Date().toISOString();
    user.profile = {
      nickname: input.nickname,
      birthYear: input.birthYear,
      gender: input.gender,
      interests: input.interests,
      agreements: nextAgreements(user.profile?.agreements ?? {}, input.agreed, now),
      completedAt: user.profile?.completedAt ?? now,
    };
    saveUsers(list);
    return user;
  },
  /** 테스트 · 개발용: 회원 정보 입력을 마친 상태로 둔다 (닉네임은 이름, 필수 약관만 동의) */
  completeProfile(userId: number, change: Partial<ProfileInput> = {}): MockUser | undefined {
    const user = mockDb.findUser(userId);
    if (!user) return undefined;
    return mockDb.updateProfile(userId, {
      nickname: Array.from(user.name).slice(0, 12).join('').padEnd(2, '님'),
      birthYear: 1994,
      gender: null,
      interests: [],
      agreed: ['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION'],
      ...change,
    });
  },
  /**
   * 회원 탈퇴 (백엔드 UserService.withdraw). 개인정보 · 회원 정보 · 약관 동의를 지우고 여행자 · 패스키를 지운다.
   * 기다리던 자동 결제는 멈추고 고른 여행자와 메일 링크를 지운다.
   * 같은 Google 계정으로 다시 로그인하면 새 회원이 된다. 이 회원의 토큰으로 오는 요청은 USER401_1 이다
   */
  withdrawUser(userId: number) {
    const list = allUsers();
    const user = list.find((u) => u.userId === userId);
    if (!user) return;
    user.withdrawnAt = new Date().toISOString();
    user.sub = `withdrawn:${userId}`;
    user.email = `withdrawn-${userId}@invalid`;
    user.name = '';
    delete user.profile;
    saveUsers(list);
    travelers = travelers.filter((t) => t.userId !== userId);
    for (const p of mockDb.passkeysOf(userId)) mockDb.deletePasskey(p.passkeyId);
    mockDb.closePasskeyReset(userId);
    for (const p of mockDb.autoPaymentsOf(userId)) {
      mockDb.saveAutoPayment(withdrawn(p, Date.now()));
    }
    savePriceWatches(allPriceWatches().filter((w) => w.userId !== userId));
  },
  /** 내 여행자: 본인이 맨 앞이고 나머지는 등록 순 (백엔드 findAllByUserIdOrderBySelfDescIdAsc) */
  travelersOf(userId: number): MockTraveler[] {
    return travelers
      .filter((t) => t.userId === userId)
      .sort((a, b) => Number(b.self) - Number(a.self) || a.travelerId - b.travelerId);
  },
  findTraveler(travelerId: number): MockTraveler | undefined {
    return travelers.find((t) => t.travelerId === travelerId);
  },
  addTraveler(
    traveler: Omit<MockTraveler, 'travelerId' | 'createdAt' | 'updatedAt'>,
  ): MockTraveler {
    const now = new Date().toISOString();
    travelerSeq += 1;
    const added = { ...traveler, travelerId: travelerSeq, createdAt: now, updatedAt: now };
    travelers.push(added);
    return added;
  },
  updateTraveler(travelerId: number, change: Partial<MockTraveler>): MockTraveler | undefined {
    const found = travelers.find((t) => t.travelerId === travelerId);
    if (!found) return undefined;
    Object.assign(found, change, { updatedAt: new Date().toISOString() });
    return found;
  },
  deleteTraveler(travelerId: number) {
    travelers = travelers.filter((t) => t.travelerId !== travelerId);
  },
  /** 테스트 · 개발용: 약관 동의를 이전 판으로 바꿔 둔다 (재동의가 필요한 상태를 만든다) */
  setAgreementVersion(userId: number, type: keyof MockProfile['agreements'], version: string) {
    const list = allUsers();
    const agreement = list.find((u) => u.userId === userId)?.profile?.agreements[type];
    if (!agreement) return;
    agreement.version = version;
    saveUsers(list);
  },
  /** 검색을 하나 만든다. 번호는 1부터 차례로 붙는다 */
  createSearch(search: Omit<MockSearch, 'searchId' | 'versionNo'>): MockSearch {
    const list = allSearches();
    const created: MockSearch = {
      searchId: list.reduce((max, s) => Math.max(max, s.searchId), 0) + 1,
      versionNo: 1,
      ...search,
    };
    list.push(created);
    saveSearches(list);
    return created;
  },
  /** 수정 요청: 같은 검색에 다음 버전을 만든다 (문장 · 시나리오는 이어받는다) */
  reviseSearch(
    searchId: number,
    change: Pick<MockSearch, 'revisionRequest' | 'startedAt'>,
  ): MockSearch | undefined {
    const list = allSearches();
    const versions = list.filter((s) => s.searchId === searchId);
    const latest = versions.reduce<MockSearch | undefined>(
      (a, s) => (!a || s.versionNo > a.versionNo ? s : a),
      undefined,
    );
    if (!latest) return undefined;
    const created: MockSearch = {
      searchId,
      versionNo: latest.versionNo + 1,
      userId: latest.userId,
      flightSentence: latest.flightSentence,
      staySentence: latest.staySentence,
      experienceSentence: latest.experienceSentence,
      scenario: latest.scenario,
      hasInterests: latest.hasInterests,
      ...change,
    };
    list.push(created);
    saveSearches(list);
    return created;
  },
  /** 검색 한 버전. versionNo 를 빼면 최신 버전 */
  findSearch(searchId: number, versionNo?: number) {
    const versions = allSearches().filter((s) => s.searchId === searchId);
    if (versionNo !== undefined) return versions.find((s) => s.versionNo === versionNo);
    return versions.reduce<MockSearch | undefined>(
      (a, s) => (!a || s.versionNo > a.versionNo ? s : a),
      undefined,
    );
  },
  /** 한 검색의 버전들 (최신이 맨 앞) */
  versionsOf(searchId: number) {
    return allSearches()
      .filter((s) => s.searchId === searchId)
      .sort((a, b) => b.versionNo - a.versionNo);
  },
  /** 한 사람의 검색들 */
  searchesOf(userId: number) {
    return allSearches().filter((s) => s.userId === userId);
  },
  /** 검색 한 버전을 바꿔 저장한다 (취소한 시각 · 고른 조합 등) */
  updateSearch(searchId: number, versionNo: number, change: Partial<MockSearch>) {
    const list = allSearches();
    const i = list.findIndex((s) => s.searchId === searchId && s.versionNo === versionNo);
    if (i < 0) return undefined;
    const next = { ...list[i]!, ...change };
    list[i] = next;
    saveSearches(list);
    return next;
  },
  /** 주문을 만든다. 번호는 1부터 차례로 붙는다 */
  addCheckout(order: Omit<MockCheckout, 'checkoutId'>): MockCheckout {
    const list = allCheckouts();
    const added: MockCheckout = { checkoutId: list.length + 1, ...order };
    list.push(added);
    saveCheckouts(list);
    return added;
  },
  findCheckout(checkoutId: number): MockCheckout | undefined {
    return allCheckouts().find((o) => o.checkoutId === checkoutId);
  },
  findSharedCheckout(shareToken: string): MockCheckout | undefined {
    return allCheckouts().find((o) => o.shareToken === shareToken);
  },
  checkoutsOf(userId: number): MockCheckout[] {
    return allCheckouts().filter((o) => o.userId === userId);
  },
  /** 주문을 바꿔 저장한다 (승인한 시각 등) */
  updateCheckout(checkoutId: number, change: Partial<MockCheckout>): MockCheckout | undefined {
    const list = allCheckouts();
    const found = list.find((o) => o.checkoutId === checkoutId);
    if (!found) return undefined;
    Object.assign(found, change);
    saveCheckouts(list);
    return found;
  },
  /** 초안을 만들 때 준 응답을 기억한다. 그 뒤에 여행자를 고쳐도 초안은 그대로다 */
  keepDraft(draft: Schemas['CheckoutDraft']) {
    drafts.set(draft.checkoutId, structuredClone(draft));
  },
  draftOf(checkoutId: number): Schemas['CheckoutDraft'] | undefined {
    return drafts.get(checkoutId);
  },
  autoPaymentsOf(userId: number): MockAutoPayment[] {
    return allAutoPayments().filter((p) => p.userId === userId);
  },
  findAutoPayment(searchId: number, versionNo: number): MockAutoPayment | undefined {
    return allAutoPayments().find((p) => p.searchId === searchId && p.versionNo === versionNo);
  },
  /** 모든 회원의 자동 결제. 메일 링크는 로그인하지 않고 와서 누구의 것인지 모른다 */
  everyAutoPayment(): readonly MockAutoPayment[] {
    return allAutoPayments();
  },
  /** 자동 결제를 적는다. 번호는 1부터 차례로 붙는다 */
  addAutoPayment(payment: Omit<MockAutoPayment, 'autoPaymentId'>): MockAutoPayment {
    const list = allAutoPayments();
    const added: MockAutoPayment = { autoPaymentId: list.length + 1, ...payment };
    list.push(added);
    saveAutoPayments(list);
    return added;
  },
  saveAutoPayment(payment: MockAutoPayment) {
    const list = allAutoPayments();
    list[list.findIndex((p) => p.autoPaymentId === payment.autoPaymentId)] = payment;
    saveAutoPayments(list);
  },
  /** 한 사람의 조건부 자동 결제를 최근에 건 순으로 */
  priceWatchesOf(userId: number): MockPriceWatch[] {
    return allPriceWatches()
      .filter((w) => w.userId === userId)
      .reverse();
  },
  addPriceWatch(watch: Omit<MockPriceWatch, 'priceWatchId' | 'cancelledAt'>): MockPriceWatch {
    const list = allPriceWatches();
    // 탈퇴하면 목록에서 지우므로 개수로 번호를 정하지 않는다
    const priceWatchId = Math.max(0, ...list.map((w) => w.priceWatchId)) + 1;
    const added = { ...watch, priceWatchId, cancelledAt: null };
    savePriceWatches([...list, added]);
    return added;
  },
  savePriceWatch(watch: MockPriceWatch) {
    savePriceWatches(
      allPriceWatches().map((w) => (w.priceWatchId === watch.priceWatchId ? watch : w)),
    );
  },
  /** 한 사람의 알림을 최근 순으로 */
  notificationsOf(userId: number): MockNotification[] {
    return allNotifications()
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.notificationId - a.notificationId);
  },
  /** 알림을 적는다. 번호는 1부터 차례로 붙는다 */
  addNotification(notice: Omit<MockNotification, 'notificationId' | 'read'>) {
    const list = allNotifications();
    list.push({ notificationId: list.length + 1, read: false, ...notice });
    saveNotifications(list);
  },
  /** upTo 와 그 전 알림을 모두 읽은 것으로 한다 */
  readNotifications(userId: number, upTo: number) {
    const list = allNotifications();
    for (const n of list) if (n.userId === userId && n.notificationId <= upTo) n.read = true;
    saveNotifications(list);
  },
  /** 검색 한 버전의 가장 최근 장소 추천 */
  findPlaces(searchId: number, versionNo: number) {
    return places.get(placesKey(searchId, versionNo));
  },
  savePlaces(searchId: number, versionNo: number, saved: MockPlaces) {
    places.set(placesKey(searchId, versionNo), saved);
    return saved;
  },
  /** 한 사람의 초기화 요청들 */
  passkeyResetsOf(userId: number): MockPasskeyReset[] {
    return allPasskeyResets().filter((r) => r.userId === userId);
  },
  /** 살아 있는 초기화 요청. 기한이 지난 것은 없는 것으로 본다 */
  openPasskeyReset(userId: number, now: number): MockPasskeyReset | undefined {
    return mockDb.passkeyResetsOf(userId).find((r) => r.open && r.expiresAt > now);
  },
  addPasskeyReset(reset: Omit<MockPasskeyReset, 'open'>): MockPasskeyReset {
    mockDb.closePasskeyReset(reset.userId);
    const added = { ...reset, open: true };
    savePasskeyResets([...allPasskeyResets(), added]);
    return added;
  },
  /** 살아 있는 요청을 닫는다 (취소 · 완료 · 패스키로 인증함) */
  closePasskeyReset(userId: number) {
    savePasskeyResets(
      allPasskeyResets().map((r) => (r.userId === userId ? { ...r, open: false } : r)),
    );
  },
  /** 한 사람의 패스키들 (등록 순) */
  passkeysOf(userId: number): MockPasskey[] {
    return allPasskeys()
      .filter((p) => p.userId === userId)
      .sort((a, b) => a.passkeyId - b.passkeyId);
  },
  findPasskey(passkeyId: number) {
    return allPasskeys().find((p) => p.passkeyId === passkeyId);
  },
  /** credential id 로 찾는다 (누구의 것이든) */
  findPasskeyByCredential(credentialId: string) {
    return allPasskeys().find((p) => p.credentialId === credentialId);
  },
  /** 패스키를 등록한다. 번호는 1부터 차례로 붙고, 지운 패스키의 번호는 다시 쓰지 않는다 */
  addPasskey(
    passkey: Pick<MockPasskey, 'userId' | 'credentialId' | 'transports' | 'backedUp'>,
  ): MockPasskey {
    const list = allPasskeys();
    const created: MockPasskey = {
      passkeyId: nextPasskeyId(list),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      ...passkey,
    };
    list.push(created);
    savePasskeys(list);
    return created;
  },
  /** 재확인에 쓴 시각을 남긴다 */
  touchPasskey(passkeyId: number) {
    // 패스키를 잃어버린 것이 아니므로 백엔드처럼 초기화 요청을 저절로 취소한다
    const owner = mockDb.findPasskey(passkeyId)?.userId;
    if (owner !== undefined) mockDb.closePasskeyReset(owner);
    const list = allPasskeys();
    const found = list.find((p) => p.passkeyId === passkeyId);
    if (!found) return;
    found.lastUsedAt = new Date().toISOString();
    savePasskeys(list);
  },
  /** 패스키를 지운다. 그 사람이 진행 중이던 challenge 도 버린다 */
  deletePasskey(passkeyId: number) {
    const list = allPasskeys();
    const i = list.findIndex((p) => p.passkeyId === passkeyId);
    if (i < 0) return;
    const [removed] = list.splice(i, 1);
    savePasskeys(list);
    if (!removed) return;
    challenges.delete(challengeKey('registration', removed.userId));
    challenges.delete(challengeKey('step-up', removed.userId));
  },
  /** 한 사람의 카드들 (최근 등록 순). 삭제한 카드는 뺀다 */
  paymentMethodsOf(userId: number): MockPaymentMethod[] {
    return allPaymentMethods()
      .filter((m) => m.userId === userId && m.status === 'ACTIVE')
      .sort((a, b) => b.paymentMethodId - a.paymentMethodId);
  },
  /** 이미 카드를 등록하는 데 쓴 인증 키인가. 삭제한 카드에 쓴 것도 다시 쓸 수 없다 */
  authKeyUsed(authKey: string): boolean {
    return allPaymentMethods().some((m) => m.authKey === authKey);
  },
  /** 카드를 등록한다. 적지 않은 값은 백엔드 Mock PG 가 주는 카드와 같은 모양으로 채운다 */
  addPaymentMethod(
    method: Pick<MockPaymentMethod, 'userId'> &
      Partial<Omit<MockPaymentMethod, 'paymentMethodId' | 'userId'>>,
  ): MockPaymentMethod {
    const list = allPaymentMethods();
    const now = new Date();
    const added: MockPaymentMethod = {
      // 삭제한 카드도 목록에 남으므로 개수로 번호를 붙여도 겹치지 않는다
      paymentMethodId: list.length + 1,
      cardCompany: '목업카드',
      cardType: 'CREDIT',
      cardLast4: '1234',
      expiryMonth: 12,
      expiryYear: now.getUTCFullYear() + 3,
      status: 'ACTIVE',
      linkedToMandate: false,
      createdAt: now.toISOString(),
      ...method,
    };
    list.push(added);
    savePaymentMethods(list);
    return added;
  },
  /** 카드를 삭제한다. 지우지 않고 DELETED 로 바꾼다 */
  deletePaymentMethod(paymentMethodId: number) {
    const list = allPaymentMethods();
    const target = list.find((m) => m.paymentMethodId === paymentMethodId);
    if (!target) return;
    target.status = 'DELETED';
    savePaymentMethods(list);
  },
  /** challenge 를 새로 둔다. 같은 종류의 이전 것은 무효가 된다 */
  saveChallenge(kind: MockChallengeKind, userId: number, challenge: MockChallenge) {
    challenges.set(challengeKey(kind, userId), challenge);
  },
  /** challenge 를 꺼내며 지운다 (한 번만 쓸 수 있다) */
  takeChallenge(kind: MockChallengeKind, userId: number): MockChallenge | undefined {
    const key = challengeKey(kind, userId);
    const found = challenges.get(key);
    challenges.delete(key);
    return found;
  },
  saveStepUpGrant(token: string, grant: MockStepUpGrant) {
    stepUpGrants.set(token, grant);
  },
  /** 재확인 토큰을 꺼내며 지운다 (한 번만 쓸 수 있다) */
  takeStepUpGrant(token: string): MockStepUpGrant | undefined {
    const found = stepUpGrants.get(token);
    stepUpGrants.delete(token);
    return found;
  },
  /** 결제 권한 서명 요청을 새로 둔다. 이전 요청은 쓸 수 없게 된다 */
  saveSigningRequest(userId: number, request: MockSigningRequest) {
    signingRequests.set(userId, request);
  },
  /** 서명 요청을 꺼내며 지운다 (한 번만 쓸 수 있다) */
  takeSigningRequest(userId: number): MockSigningRequest | undefined {
    const found = signingRequests.get(userId);
    signingRequests.delete(userId);
    return found;
  },
  /** 조건에 받을 서명 요청을 새로 둔다. 같은 종류의 이전 요청은 쓸 수 없게 된다 */
  saveTermsSigning<K extends keyof MockSignedTerms>(
    kind: K,
    userId: number,
    signing: MockTermsSigning<MockSignedTerms[K]>,
  ) {
    termsSignings.set(`${kind}:${userId}`, signing);
  },
  /** 조건의 서명 요청을 꺼내며 지운다 (한 번만 쓸 수 있다) */
  takeTermsSigning<K extends keyof MockSignedTerms>(
    kind: K,
    userId: number,
  ): MockTermsSigning<MockSignedTerms[K]> | undefined {
    const key = `${kind}:${userId}`;
    const found = termsSignings.get(key);
    termsSignings.delete(key);
    return found as MockTermsSigning<MockSignedTerms[K]> | undefined;
  },
  /** 한 사람의 결제 권한들 (최근 등록 순). 폐기 · 만료된 것도 들어 있다 */
  mandatesOf(userId: number): MockMandate[] {
    return allMandates()
      .filter((m) => m.userId === userId)
      .sort((a, b) => b.mandateId - a.mandateId);
  },
  /** 지금 유효한 결제 권한. 저장된 상태가 ACTIVE 여도 유효기간(한국 날짜 마지막 날까지)이 지났으면 없다 */
  activeMandateOf(userId: number, now: number): MockMandate | undefined {
    const today = seoulDate(now);
    return allMandates().find(
      (m) => m.userId === userId && m.status === 'ACTIVE' && m.document.validUntil >= today,
    );
  },
  /** 유효한 결제 권한에 묶인 카드인가 */
  cardLinked(card: MockPaymentMethod, now: number): boolean {
    if (card.linkedToMandate) return true;
    const today = seoulDate(now);
    return allMandates().some(
      (m) =>
        m.paymentMethodId === card.paymentMethodId &&
        m.status === 'ACTIVE' &&
        m.document.validUntil >= today,
    );
  },
  /**
   * 결제 권한을 등록한다. 쓰던 권한은 폐기한다(유효기간이 이미 지났으면 EXPIRED 로 둔다).
   * 카드 연결은 ACTIVE 권한을 보고 정하므로 새 권한의 카드로 저절로 옮겨 간다.
   */
  addMandate(
    mandate: Omit<MockMandate, 'mandateId' | 'status' | 'signedAt' | 'revokedAt'>,
    now: number,
  ): MockMandate {
    const list = latestMandates();
    const signedAt = new Date(now).toISOString();
    const previous = list.find((m) => m.userId === mandate.userId && m.status === 'ACTIVE');
    if (previous) {
      const expired = previous.document.validUntil < seoulDate(now);
      previous.status = expired ? 'EXPIRED' : 'REVOKED';
      if (!expired) previous.revokedAt = signedAt;
    }
    const added: MockMandate = {
      ...mandate,
      // 폐기한 권한도 목록에 남으므로 개수로 번호를 붙여도 겹치지 않는다
      mandateId: list.length + 1,
      status: 'ACTIVE',
      signedAt,
      revokedAt: null,
    };
    list.push(added);
    saveMandates(list);
    return added;
  },
  /**
   * 내 결제 권한을 폐기한다. 없거나 남의 권한이면 'NOT_FOUND', 이미 폐기했거나 유효기간이 지났으면 'CLOSED'.
   * 카드 연결은 ACTIVE 권한을 보고 정하므로 저절로 풀린다
   */
  revokeMandate(
    userId: number,
    mandateId: number,
    now: number,
  ): MockMandate | 'NOT_FOUND' | 'CLOSED' {
    // 다른 탭이 그사이 등록 · 폐기했을 수 있어 저장소에서 다시 읽는다
    const list = latestMandates();
    const target = list.find((m) => m.mandateId === mandateId && m.userId === userId);
    if (!target) return 'NOT_FOUND';
    if (target.status !== 'ACTIVE' || target.document.validUntil < seoulDate(now)) return 'CLOSED';
    target.status = 'REVOKED';
    target.revokedAt = new Date(now).toISOString();
    saveMandates(list);
    return target;
  },
  /** 이미 쓴(폐기된) refresh token 인가 */
  refreshTokenUsed(token: string): boolean {
    return usedRefreshTokens.has(token);
  },
  /** refresh token 을 한 번 쓴다. 이미 쓴 것이면 false */
  useRefreshToken(token: string): boolean {
    if (usedRefreshTokens.has(token)) return false;
    usedRefreshTokens.add(token);
    return true;
  },
};

export function resetMockDb() {
  usedRefreshTokens.clear();
  users = null;
  searches = null;
  checkouts = null;
  drafts.clear();
  notifications = null;
  autoPayments = null;
  priceWatches = null;
  places.clear();
  travelers = [];
  travelerSeq = 0;
  passkeys = null;
  passkeySeq = null;
  passkeyResets = null;
  paymentMethods = null;
  mandates = null;
  mandatesUnsaved = false;
  challenges.clear();
  stepUpGrants.clear();
  signingRequests.clear();
  termsSignings.clear();
  try {
    localStorage.removeItem(USERS_KEY);
    localStorage.removeItem(PASSKEYS_KEY);
    localStorage.removeItem(PASSKEY_SEQ_KEY);
    localStorage.removeItem(PASSKEY_RESETS_KEY);
    localStorage.removeItem(PAYMENT_METHODS_KEY);
    localStorage.removeItem(MANDATES_KEY);
    sessionStorage.removeItem(SEARCHES_KEY);
    sessionStorage.removeItem(CHECKOUTS_KEY);
    sessionStorage.removeItem(NOTIFICATIONS_KEY);
    sessionStorage.removeItem(AUTO_PAYMENTS_KEY);
    sessionStorage.removeItem(PRICE_WATCHES_KEY);
  } catch {
    // 저장소가 없는 환경
  }
}
