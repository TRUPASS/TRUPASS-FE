// 흐름 검사가 백엔드(core) 대신 응답한다. 규칙은 백엔드 코드와 같다.
//   POST /auth/google  — ID 토큰 검증 → 처음이면 가입(newUser) → 토큰 쌍 (AuthService · UserService)
//   POST /auth/refresh — refresh token 은 한 번만 쓴다. 이미 쓴 것이 오면 그 사람의 것을 모두 폐기한다 (RefreshTokenService)
//   POST /auth/logout  — refresh token 폐기
//   GET  /users/me     — 토큰이 없으면 COMMON401, 틀렸거나 만료됐으면 COMMON401_1. 회원 정보 입력 여부(profileCompleted)와 약관 동의를 준다
//   PUT  /users/me/profile — 회원 정보 입력 · 수정 (UserController). GET /terms — 약관 판(모두 v1)
//   GET  /travelers    — 결제 확인 화면의 탑승객 · 투숙객 목록 (본인과 동반자, 둘 다 여권이 있다)
//   검색(계약 B1 · B2) — POST /searches · GET …/progress · POST …/cancel · GET …/versions/{n} · GET …/combination
//                       진행 상태는 시작한 뒤 흐른 시간으로 정한다 (흐름 검사가 오래 걸리지 않게 단계마다 1.5초)
//   결과 목록 · 조합 바꾸기 · 수정 요청 · 검색 기록 (FE 가 배포본 결과 화면에 맞춰 적은 계약)
//                     — GET …/offers · PUT …/combination · POST /searches/{id}/versions · GET /searches/{id}/versions
//                       금액은 아래에 미리 적어 둔 값이다 (추가 선택은 두지 않는다)
//   결제 권한 등록 — GET /payment-methods (카드가 한 장 있다) · POST /mandates/signing-options · POST /mandates · GET /mandates/me · GET · DELETE /mandates/{id}
//   자동 결제    — GET /auto-payments/me · GET …/versions/{n}/auto-payment · POST /auto-payments/{id}/cancel. POST /searches 의 autoPayment 로 켠다
//                       실제 서버처럼 처음에는 닫혀 있고, openAutoPayment() 로 연다. 메일을 보낸 뒤 고른 시간(3~7분)을 기다리며, skip(ms) 로 서버의 시각을 앞당긴다
//                       상태를 정하는 규칙은 MSW 와 같은 파일(src/mocks/autoPaymentEngine.ts)이다
//   조건부 자동 결제 — POST /price-watches/signing-options · GET · POST /price-watches · POST /price-watches/{id}/cancel. 규칙은 src/mocks/priceWatchEngine.ts 다
//   패스키       — GET /passkeys (처음부터 하나 있다) · POST /passkeys/registration/options · verify · DELETE /passkeys/{id}. 패스키가 하나도 없는
//                       사람이 새로 등록하면 남아 있던 카드를 지우고 결제 권한을 폐기한다 (PasskeyService · OldCardRemover)
//   재확인       — POST /step-up/options · POST /step-up/verify. 받은 토큰은 그 동작 · 대상에 한 번만 쓴다 (StepUpService)
//   주문(결제)   — POST /checkouts · POST /checkouts/{id}/approve · GET /checkouts/{id} (CheckoutDraftService · CheckoutService)
//                       진행 상태는 승인한 뒤 흐른 시간으로 정한다 (단계마다 0.6초)
//   예약 취소    — GET · POST /checkouts/{id}/cancellation. 판매자마다 수수료 10%를 떼고 3초 뒤에 끝난다 (CheckoutCancellationService)
//   내 여행 · 문서함 — GET /trips · GET /trips/{id} · GET …/calendar · GET · POST · DELETE …/share · GET /shared-trips/{token} · GET …/documents · GET …/documents/pdf · POST …/documents/mail (TripService · DocumentService)
//                       확정 메일은 요청한 지 3초가 지나면 보낸 것(SENT)이 된다. PDF 는 여는 데 문제없는 빈 문서다
//   결제 내역 · 알림 — GET /payments · GET /notifications · GET …/unread-count · POST …/read (PaymentHistoryService · NotificationService)
//                       주문이 끝나거나 취소가 끝난 때를 알림 한 건으로 본다. 한 쪽에 다 담겨 다음 쪽은 없다
//   장소 추천    — GET · POST …/places · GET …/places/map-info. 만들면 장소 세 곳을 바로 준다 (PlaceMapInfoService)
//                       평점과 실제 도보 시간은 1번 장소에 둘 다, 2번에 도보 시간만 있고 3번은 찾지 못한 것으로 둔다
//   최근 검색 (새 검색 화면) — GET /searches?limit=. 검색마다 한 줄, 다시 열 버전은 COMPLETED · IN_PROGRESS 중 가장 최신
// 응답은 모두 {isSuccess, code, message, result} 형식이고, 다른 출처(origin)에서 부르므로 CORS 머리글을 붙인다.

import { randomBytes } from 'node:crypto';
import {
  advanced,
  autoPaymentActive,
  autoPaymentView,
  newAutoPayment,
  notPaidNotice,
  stopped,
  stopTokenOf,
} from '../../src/mocks/autoPaymentEngine.ts';

import {
  atNight,
  checkTimesOf,
  deadlineAllowed,
  expiredNotice,
  priceWatchView,
} from '../../src/mocks/priceWatchEngine.ts';

// 가짜 ID 토큰 'fake:<이름>' 이 가리키는 Google 계정
const ACCOUNTS = {
  traveler: { email: 'traveler@example.com', name: '여행자', emailVerified: true },
  // 같은 브라우저를 이어서 쓰는 다른 사람
  other: { email: 'other@example.com', name: '다음 사람', emailVerified: true },
  unverified: { email: 'unverified@example.com', name: '미인증', emailVerified: false },
};

// 결제 권한 등록 화면이 쓰는 카드와 패스키
const CARD = {
  paymentMethodId: 1,
  cardCompany: '목업카드',
  cardType: 'CREDIT',
  cardLast4: '4821',
  expiryMonth: 12,
  expiryYear: 2029,
  status: 'ACTIVE',
  linkedToMandate: false,
  createdAt: '2026-12-01T00:00:00Z',
};
const PASSKEY = {
  passkeyId: 1,
  createdAt: '2026-12-01T00:00:00Z',
  lastUsedAt: null,
  transports: ['internal'],
  backedUp: false,
};

// 검색 진행 시간표 (시작 뒤 ms). 폴링 간격(1.5초)과 엇갈리게 두어 단계마다 한 번은 보이게 한다
const STEP_AT = [
  [1000, 'PARSING'],
  [2500, 'FLIGHT'],
  [4000, 'STAY'],
  [5500, 'SUMMARY'],
];
/** 이 시각의 한국 날짜 'YYYY-MM-DD'. 앱의 src/shared/lib/seoulDate.ts 와 같은 규칙이다 */
const seoulDate = (ms) => new Date(ms + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
const DAY_MS = 86_400_000;
const plusDays = (day, days) =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

// 여행 날짜: 토요일에 떠나 2박. 출발이 2주 안으로 다가오면 4주씩 미뤄, 언제 검사해도 앞으로 떠나는 여행이다
const DEPART = (() => {
  const soonest = plusDays(seoulDate(Date.now()), 14);
  let day = '2027-01-09';
  while (day < soonest) day = plusDays(day, 28);
  return day;
})();
const RETURN = plusDays(DEPART, 2);
/** 요청 표의 날짜: 연.월.일 (요일) */
const dayText = (day) =>
  `${day.replaceAll('-', '.')} (${'일월화수목금토'[new Date(day).getUTCDay()]})`;
/** 월 일 */
const monthDay = (day) => day.slice(5).split('-').map(Number).join('월 ') + '일';
const TRIP = {
  originCountry: '대한민국',
  destinationCountry: '일본',
  originCountryCode: 'KR',
  originCity: '부산',
  destinationCountryCode: 'JP',
  destinationCity: '오사카',
  departDateFrom: DEPART,
  departDateTo: DEPART,
  returnDate: RETURN,
  departTimeFrom: null,
  departTimeTo: null,
  adultCount: 2,
  nights: 2,
};
// 목적지 여행 정보 (외교부 여행경보 · 무비자 일수). 문장 해석이 끝나기 전에는 null 이다
const DESTINATION = {
  countryCode: 'JP',
  countryName: '일본',
  advisoryLevel: 3,
  advisoryLabel: '여행경보 일부 지역 3단계 출국권고',
  advisoryTone: 'INFO',
  visaFreeDays: 90,
  visaLabel: '무비자 90일',
  checkedAt: '2026-11-28T01:30:00Z',
};
const expiresBefore = (traveler, day) => traveler.passport.expiresOn < day;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** 그날의 몇 달 뒤. 없는 날이면 말일이다 (백엔드 LocalDate.plusMonths) */
function plusMonths(day, months) {
  const [year, month, date] = day.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  const moved = new Date(Date.UTC(year, month - 1 + months, Math.min(date, lastDay)));
  return moved.toISOString().slice(0, 10);
}

/**
 * 이 시각에 서명하는 1년짜리 결제 권한의 유효기간: 오늘(한국 날짜)부터 1년 뒤의 하루 전까지.
 * 그 달에 없는 날이면 말일로 본다 (앱의 lastDayOfTerm 과 같다)
 */
export function mandateTerm(ms = Date.now()) {
  const validFrom = seoulDate(ms);
  const [year, month, day] = validFrom.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year + 1, month, 0)).getUTCDate();
  const end = new Date(Date.UTC(year + 1, month - 1, Math.min(day, lastDay) - 1));
  return { validFrom, validUntil: end.toISOString().slice(0, 10) };
}

// 결과 목록: 항공권 3건(요청에 가까운 순)과 항공권마다 숙소 3곳(순위 순). 1순위 + 1순위가 기본 조합이다
const leg = (flightNo, origin, destination, departingAt, arrivingAt, durationMinutes) => ({
  flightNo,
  origin,
  destination,
  departingAt,
  arrivingAt,
  durationMinutes,
  stops: 0,
});
const HOTELS = [
  ['난바 리버사이드 호텔', 4, '난바역 도보 4분', '스탠다드 트윈', true, 276400],
  ['도톤보리 스테이', 3, '닛폰바시역 도보 2분', '세미더블', false, 241000],
  ['신사이바시 그랜드', 4, '신사이바시역 도보 3분', '디럭스 더블', true, 312800],
];
const OFFER_FLIGHTS = [
  [
    101,
    '7C',
    '제주항공',
    318000,
    ['추천'],
    `요청한 ${monthDay(DEPART)} 저녁 19:05 출발`,
    leg('7C 1351', 'PUS', 'KIX', `${DEPART}T19:05:00`, `${DEPART}T20:30:00`, 85),
    leg('7C 1352', 'KIX', 'PUS', `${RETURN}T21:30:00`, `${RETURN}T23:00:00`, 90),
  ],
  [
    102,
    'MM',
    '피치항공',
    286000,
    ['최저가'],
    `요청한 ${monthDay(DEPART)} 저녁 18:20 출발`,
    leg('MM 012', 'PUS', 'KIX', `${DEPART}T18:20:00`, `${DEPART}T19:45:00`, 85),
    leg('MM 011', 'KIX', 'PUS', `${RETURN}T20:05:00`, `${RETURN}T21:35:00`, 90),
  ],
  [
    103,
    'KE',
    '대한항공',
    402000,
    [],
    `요청한 ${monthDay(DEPART)} 저녁 19:40 출발`,
    leg('KE 2117', 'PUS', 'KIX', `${DEPART}T19:40:00`, `${DEPART}T21:00:00`, 80),
    leg('KE 2118', 'KIX', 'PUS', `${RETURN}T22:00:00`, `${RETURN}T23:25:00`, 85),
  ],
];
// 조합마다의 합계 (항공권 id → 숙소 순서대로). 계산하지 않고 적어 둔다
const TOTALS = {
  101: [594400, 559000, 630800],
  102: [562400, 527000, 598800],
  103: [678400, 643000, 714800],
};
const stayId = (flightId, i) => 200 + (flightId - 101) * 10 + i + 1;
function offerFlights() {
  return OFFER_FLIGHTS.map(([id, code, name, price, tags, fit, outbound, inbound], rank) => ({
    rank: rank + 1,
    flightOfferId: id,
    source: 'Duffel',
    airlineCode: code,
    airlineName: name,
    cabinClass: 'ECONOMY',
    passengerCount: 2,
    priceAmount: price,
    baggage: '위탁 15kg 포함',
    fit,
    tags,
    outbound,
    inbound,
    stayFromAmount: 241000,
    stays: HOTELS.map(([hotelName, stars, area, roomType, breakfastIncluded, priceAmount], i) => ({
      rank: i + 1,
      stayOfferId: stayId(id, i),
      source: 'LiteAPI',
      hotelName,
      stars,
      area,
      address: null,
      reviewScore: null,
      reviewCount: null,
      roomType,
      breakfastIncluded,
      refundable: true,
      cancelPolicy: '체크인 3일 전까지 무료 취소',
      checkIn: DEPART,
      checkOut: RETURN,
      nights: 2,
      priceAmount,
      imageUrl: null,
      tags: i === 0 ? ['추천'] : [],
      isNew: false,
      addons: [],
    })),
    addons: [],
  }));
}

// 결제 확인에서 고르는 여행자. 여권번호는 끝 4자리만 준다
const TRAVELERS = [
  [1, true, 'HONG', 'GILDONG', '1994-03-22', 'FEMALE', '1234', '2032-01-01'],
  // 여행은 끝까지 유효하지만 입국일부터 6개월 안에 만료된다
  [2, false, 'KIM', 'MINSU', '1993-07-09', 'MALE', '5678', plusMonths(DEPART, 4)],
].map(([travelerId, self, familyName, givenName, birthDate, gender, last4, expiresOn]) => ({
  travelerId,
  self,
  nameKo: null,
  familyName,
  givenName,
  birthDate,
  gender,
  nationality: 'KR',
  passport: { numberMasked: `*****${last4}`, expiresOn, issuingCountry: 'KR' },
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
}));

// 주문 단계의 순서와 단계 하나에 걸리는 시간
const CHECKOUT_STEPS = [
  ['HOLD', 'A'],
  ['HOLD', 'B'],
  ['COLLECT', 'trupass'],
  ['PAY', 'A'],
  ['PAY', 'B'],
  ['CONFIRM', 'A'],
  ['CONFIRM', 'B'],
];
const CHECKOUT_STEP_MS = 600;

/** 예약을 취소하는 데 걸리는 시간 */
const CANCEL_MS = 3_000;

/** 지금 취소하면 돌려받을 금액: 항목마다 수수료 10%(1원 미만은 버린다)를 뗀다 */
function cancellationQuote({ checkoutId, totalAmount, trip }) {
  const items = trip.items.map((item) => {
    const feeAmount = Math.floor(item.amount / 10);
    return { ...item, refundAmount: item.amount - feeAmount, feeAmount };
  });
  const feeAmount = items.reduce((sum, item) => sum + item.feeAmount, 0);
  const refundAmount = totalAmount - feeAmount;
  return { checkoutId, totalAmount, refundAmount, feeAmount, currency: 'KRW', items };
}

/** 예약이 끝난 주문이면 여행의 상태, 아니면 undefined */
const tripStatus = ({ status }) =>
  ({ COMPLETED: 'CONFIRMED', CANCELLING: 'CANCELLING', CANCELLED: 'CANCELLED' })[status];

/** 주문의 진행 상태. 단계를 하나씩 끝내고, 취소를 요청하면 잠시 뒤 취소가 끝난다 */
function checkoutProgress(order, now) {
  const { checkoutId, totalAmount, approvedAt, cancellation, autoPaid = false, draft } = order;
  const cancelled = cancellation && now >= cancellation.at + CANCEL_MS;
  const passed = approvedAt ? Math.floor((now - approvedAt) / CHECKOUT_STEP_MS) : 0;
  const done = passed >= CHECKOUT_STEPS.length;
  return {
    checkoutId,
    status: cancellation
      ? cancelled
        ? 'CANCELLED'
        : 'CANCELLING'
      : !approvedAt
        ? 'DRAFT'
        : done
          ? 'COMPLETED'
          : 'IN_PROGRESS',
    totalAmount,
    currency: 'KRW',
    failureCode: null,
    items: draft.items,
    steps: CHECKOUT_STEPS.map(([type, merchantId], i) => ({
      type,
      merchantId,
      status: i < passed ? 'SUCCEEDED' : 'PENDING',
      errorCode: null,
    })),
    createdAt: iso(order.createdAt),
    approvedAt: approvedAt ? iso(approvedAt) : null,
    finishedAt: done ? iso(approvedAt + CHECKOUT_STEPS.length * CHECKOUT_STEP_MS) : null,
    cancellation: cancellation
      ? {
          requestedAt: iso(cancellation.at),
          agreedRefundAmount: cancellation.agreed,
          refundedAmount: cancelled ? cancellation.refund : null,
          cancelledAt: cancelled ? iso(cancellation.at + CANCEL_MS) : null,
          errorCode: null,
        }
      : null,
    autoPaid,
    draft: approvedAt ? null : draft,
  };
}

/** 검색 하나의 지금 상태 */
function phase(search, now) {
  if (search.canceledAt) return { status: 'CANCELED', step: 'FLIGHT', endedAt: search.canceledAt };
  const t = now - search.startedAt;
  const step = STEP_AT.find(([until]) => t < until)?.[1];
  return step
    ? { status: 'IN_PROGRESS', step }
    : { status: 'COMPLETED', step: 'SUMMARY', endedAt: search.startedAt + STEP_AT.at(-1)[0] };
}

// 추천 장소 세 곳. 도보 시간은 직선거리로 어림한 값이라 "약" 이 붙는다
const PLACES = [
  ['나카노시마 미술관', '美術館', '미술관', 34.6917, 135.4925, 650, 10],
  ['오사카 역사 박물관', '大阪歴史博物館', '박물관', 34.6826, 135.5206, 1200, 19],
  ['난바 우동 골목', 'なんばうどん横丁', '음식점', 34.6655, 135.5011, 300, 5],
];
function placesOf(search) {
  const { no, stay, revisions, at } = search.places;
  const places = PLACES.map(([name, localName, kind, latitude, longitude, m, minutes], i) => ({
    no: i + 1,
    name,
    localName,
    nameAlt: null,
    kind,
    why: '숙소에서 걸어갈 수 있습니다.',
    fit: i === 0 ? '미술관' : null,
    category: null,
    latitude,
    longitude,
    distanceMeters: m,
    distance: m < 1000 ? `${m}m` : `${(m / 1000).toFixed(1)}km`,
    walkMinutes: minutes,
    walk: `도보 약 ${minutes}분`,
    website: null,
    mapUrl: `https://www.google.com/maps/search/?api=1&query=${latitude}%2C${longitude}`,
    address: null,
    evidenceNos: [],
    photoUrl: null,
    photoThumbnailUrl: null,
    photoPageUrl: null,
    photoSource: null,
    photoAuthor: null,
    reviews: [],
  }));
  return {
    searchId: search.searchId,
    versionNo: search.versionNo,
    recommendationNo: no,
    createdAt: iso(at),
    hotel: {
      stayOfferId: stay.stayOfferId,
      name: stay.hotelName,
      address: null,
      latitude: 34.6659,
      longitude: 135.5013,
      current: stay.stayOfferId === combinationOf(search).stay.stayOfferId,
    },
    area: '難波',
    areaKo: '난바',
    request: search.experienceSentence ?? '',
    revisions,
    phrases: ['미술관'],
    selectedBy: 'LLM',
    placeCount: places.length,
    groups: [{ key: 'fit', title: '요청사항과 맞는 곳', sub: null, radiusMeters: 3000, places }],
    sources: [],
    sourceSummary: {
      placeData: 'Overture Maps',
      placeCount: places.length,
      webEngine: null,
      webSourceCount: 0,
      reviewCount: 0,
      reviewSites: [],
    },
    notices: [],
    dataNotice: '장소 데이터: Overture Maps Foundation',
  };
}
const MAP_INFO = (recommendationNo) => ({
  recommendationNo,
  attribution: 'Google Maps',
  walkNotice: '도보 경로는 베타 버전이며 보도나 보행자 길이 빠져 있을 수 있습니다.',
  places: [
    {
      no: 1,
      rating: 4.5,
      ratingCount: 9214,
      ratingUrl: 'https://maps.google.com/?cid=1',
      walkMinutes: 13,
      walk: '도보 13분',
      distance: '920m',
    },
    {
      no: 2,
      rating: null,
      ratingCount: null,
      ratingUrl: null,
      walkMinutes: 24,
      walk: '도보 24분',
      distance: '1.7km',
    },
  ],
});

/** 고른 조합(없으면 1순위 + 1순위)과 그 금액. 끝난 검색에만 있다 */
function combinationOf(search) {
  const { flightOfferId, stayOfferId } = search.selection ?? {
    flightOfferId: 101,
    stayOfferId: 201,
  };
  const flight = offerFlights().find((f) => f.flightOfferId === flightOfferId);
  const i = flight.stays.findIndex((x) => x.stayOfferId === stayOfferId);
  const stay = flight.stays[i];
  // 끝난 검색이므로 끝난 시각은 묻는 때와 상관없다
  const at = iso(search.selectedAt ?? phase(search, Infinity).endedAt);
  return {
    combinationId: 40 + search.searchId,
    searchId: search.searchId,
    versionNo: search.versionNo,
    flight: {
      flightOfferId,
      airlineName: flight.airlineName,
      outboundFlightNo: flight.outbound.flightNo,
      inboundFlightNo: flight.inbound.flightNo,
      cabinClass: 'ECONOMY',
      passengerCount: 2,
    },
    stay: {
      stayOfferId,
      hotelName: stay.hotelName,
      roomType: stay.roomType,
      nights: 2,
      breakfastIncluded: stay.breakfastIncluded,
    },
    addons: [],
    flightAmount: flight.priceAmount,
    stayAmount: stay.priceAmount,
    addonAmount: 0,
    totalAmount: TOTALS[flightOfferId][i],
    budgetAmount: null,
    budgetGap: null,
    currency: 'KRW',
    selectedAt: at,
    updatedAt: at,
  };
}

/** 주문할 때 복사해 두는 여행 내용 */
function tripOf(c) {
  const flight = offerFlights().find((f) => f.flightOfferId === c.flight.flightOfferId);
  const stay = flight.stays.find((s) => s.stayOfferId === c.stay.stayOfferId);
  const names = { PUS: '김해', KIX: '간사이' };
  const leg = (l) => ({
    flightNo: l.flightNo,
    origin: l.origin,
    originName: names[l.origin] ?? null,
    destination: l.destination,
    destinationName: names[l.destination] ?? null,
    departingAt: l.departingAt,
    arrivingAt: l.arrivingAt,
    durationMinutes: l.durationMinutes ?? null,
    stops: l.stops,
  });
  return {
    flight: {
      airlineName: flight.airlineName,
      cabinClass: flight.cabinClass,
      bookingNo: 'MRA-000001',
      outbound: leg(flight.outbound),
      inbound: leg(flight.inbound),
    },
    stay: {
      hotelName: stay.hotelName,
      roomType: stay.roomType,
      address: stay.address,
      latitude: null,
      longitude: null,
      breakfastIncluded: stay.breakfastIncluded,
      checkIn: stay.checkIn,
      checkOut: stay.checkOut,
      nights: stay.nights,
      bookingNo: 'MRB-000001',
    },
    items: [
      { category: 'FLIGHT', title: `${flight.airlineName} 항공권`, amount: c.flightAmount },
      { category: 'STAY', title: `${stay.hotelName} ${stay.nights}박`, amount: c.stayAmount },
    ],
  };
}

/** 확정 메일을 보내는 데 걸리는 시간 */
const MAIL_MS = 3_000;
const DOCS = [
  ['RECEIPT', '결제 영수증', 'receipt'],
  ['FLIGHT', '항공 예약 확정서', 'flight'],
  ['STAY', '숙소 예약 확정서', 'stay'],
];

/** 마지막으로 요청한 메일. 예약이 끝나거나 취소가 끝나면 한 통, 그 뒤로는 다시 보낸 것 */
function mailOf(order, now) {
  const { cancellation } = order;
  const cancelledAt = cancellation ? cancellation.at + CANCEL_MS : 0;
  const requestedAt = Math.max(
    order.approvedAt + CHECKOUT_STEPS.length * CHECKOUT_STEP_MS,
    now >= cancelledAt ? cancelledAt : 0,
    order.mailResentAt?.at(-1) ?? 0,
  );
  const sent = now - requestedAt >= MAIL_MS;
  return {
    status: sent ? 'SENT' : 'PENDING',
    requestedAt: iso(requestedAt),
    sentAt: sent ? iso(requestedAt + MAIL_MS) : null,
  };
}

/** 한 쪽짜리 빈 PDF */
const EMPTY_PDF = (() => {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  ];
  let file = '%PDF-1.4\n';
  const rows = objects.map((body, i) => {
    const at = String(file.length).padStart(10, '0');
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return `${at} 00000 n \n`;
  });
  const xref = file.length;
  file += `xref\n0 4\n0000000000 65535 f \n${rows.join('')}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(file, 'latin1');
})();

/** 예약이 끝난 주문의 여행 상세 */
function tripDetail(order, now) {
  const { flight, stay, items } = order.trip;
  const startDate = flight.outbound.departingAt.slice(0, 10);
  const endDate = flight.inbound.arrivingAt.slice(0, 10);
  const days = (from, to) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
  const paidOn = seoulDate(order.approvedAt).replaceAll('-', '');
  const progress = checkoutProgress(order, now);
  const ended = progress.status === 'CANCELLED' ? progress.cancellation : null;
  return {
    summary: {
      tripId: order.checkoutId,
      orderNo: `TP-${paidOn}-${String(order.checkoutId).padStart(4, '0')}`,
      title: `오사카 ${stay.nights}박 ${days(startDate, endDate) + 1}일`,
      status: tripStatus(progress),
      phase: 'UPCOMING',
      daysUntilDeparture: Math.max(0, days(seoulDate(now), startDate)),
      destinationName: '오사카',
      startDate,
      endDate,
      nights: stay.nights,
      travelerCount: 2,
      airlineName: flight.airlineName,
      hotelName: stay.hotelName,
      totalAmount: order.totalAmount,
      currency: 'KRW',
    },
    flight,
    stay,
    schedule: [
      { date: startDate, endDate: startDate, items: ['OUTBOUND_FLIGHT', 'CHECK_IN'] },
      { date: plusDays(startDate, 1), endDate: plusDays(startDate, 1), items: ['FREE'] },
      { date: endDate, endDate, items: ['CHECK_OUT', 'INBOUND_FLIGHT'] },
    ],
    places: { searchId: order.searchId, versionNo: order.versionNo, count: 0 },
    payment: {
      totalAmount: order.totalAmount,
      currency: 'KRW',
      items,
      cardCompany: CARD.cardCompany,
      cardLast4: CARD.cardLast4,
      paidAt: iso(order.approvedAt),
    },
    cancellable: progress.status === 'COMPLETED',
    cancellation: ended && {
      cancelledAt: ended.cancelledAt,
      refundedAmount: ended.refundedAmount,
      feeAmount: order.totalAmount - ended.refundedAmount,
    },
  };
}

/** 여행 일정 캘린더 파일 (TripCalendar). 시각은 현지 시각 그대로 적는다 */
function calendarFile({ summary, flight, stay }, at) {
  const digits = (at) => at.replace(/[-:]/g, '');
  const event = (kind, title, ...when) => [
    'BEGIN:VEVENT',
    `UID:trip-${summary.tripId}-${kind}@trupass`,
    `DTSTAMP:${digits(iso(at).slice(0, 19))}Z`,
    ...when,
    `SUMMARY:(테스트) ${title}`,
    'END:VEVENT',
  ];
  const fly = (kind, leg) =>
    event(
      kind,
      `${flight.airlineName} ${leg.flightNo} ${leg.originName} → ${leg.destinationName}`,
      `DTSTART:${digits(leg.departingAt)}`,
      `DTEND:${digits(leg.arrivingAt)}`,
    );
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Trupass//Trip//KO',
    ...fly('outbound', flight.outbound),
    ...fly('inbound', flight.inbound),
    ...event(
      'stay',
      `숙소: ${stay.hotelName}`,
      `DTSTART;VALUE=DATE:${digits(stay.checkIn)}`,
      `DTEND;VALUE=DATE:${digits(plusDays(stay.checkOut, 1))}`,
    ),
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

/** 지금 열려 있는 공유 링크. 확정된 여행이 아니면 닫힌다 (TripShareService) */
function shareLink(order, now) {
  const { status, endDate } = tripDetail(order, now).summary;
  return order.shareToken && status === 'CONFIRMED'
    ? { token: order.shareToken, openUntil: plusDays(endDate, 7) }
    : null;
}

/** 링크로 본 일정. 항공편 · 숙소 · 날짜만 있다 */
function sharedTrip({ summary, flight, stay, schedule }) {
  const { title, destinationName, startDate, endDate, nights } = summary;
  const { airlineName, outbound, inbound } = flight;
  const { hotelName, address, latitude, longitude, checkIn, checkOut } = stay;
  return {
    testBooking: true,
    title,
    destinationName,
    startDate,
    endDate,
    nights,
    flight: { airlineName, outbound, inbound },
    stay: { hotelName, address, latitude, longitude, checkIn, checkOut },
    schedule,
  };
}

/** 결제 내역 한 줄. 카드로 결제한 뒤의 주문만 나온다 */
function paymentRow(order, now) {
  const { status, cancellation } = checkoutProgress(order, now);
  const { orderNo, title } = tripDetail(order, now).summary;
  const booked = tripStatus({ status }) !== undefined;
  return {
    checkoutId: order.checkoutId,
    orderNo,
    orderName: title,
    status: {
      IN_PROGRESS: 'PROCESSING',
      COMPLETED: 'PAID',
      CANCELLING: 'REFUNDING',
      CANCELLED: 'PARTIALLY_REFUNDED',
    }[status],
    amount: order.totalAmount,
    refundedAmount: cancellation?.refundedAmount ?? 0,
    currency: 'KRW',
    cardCompany: CARD.cardCompany,
    cardLast4: CARD.cardLast4,
    paidAt: iso(order.approvedAt),
    refundedAt: cancellation?.cancelledAt ?? null,
    tripId: booked ? order.checkoutId : null,
  };
}

/** 지금까지 정해진 이 주문의 결과마다 알림 한 건 */
function outcomesOf(order, now) {
  const { finishedAt, cancellation } = checkoutProgress(order, now);
  const { title } = order.approvedAt ? tripDetail(order, now).summary : {};
  const notice = (type, createdAt) =>
    createdAt && { type, subject: title, checkoutId: order.checkoutId, createdAt };
  return [
    notice('BOOKING_CONFIRMED', finishedAt),
    notice('BOOKING_CANCELLED', cancellation?.cancelledAt),
  ].filter(Boolean);
}

const NO_MANDATE = [
  'MANDATE404_2',
  '사용할 수 있는 결제 권한이 없습니다. 결제 권한을 먼저 등록해 주세요.',
];

/** 진행 중인 자동 결제를 멈출 때의 답 (AUTOPAY409_2) */
const STARTED = [
  409,
  'AUTOPAY409_2',
  '이미 결제가 시작돼 멈출 수 없습니다. 예약이 끝나면 내 여행에서 취소할 수 있습니다.',
];

/** now: 지금 시각(ms)을 주는 함수. 검색 · 주문 · 자동 결제의 진행과 결제 권한의 유효기간을 이 시계로 정한다. skip(ms) 으로 앞당긴다 */
export function createFakeBackend({ now: clock = Date.now } = {}) {
  let ahead = 0;
  const now = () => clock() + ahead;
  const users = new Map(); // 계정 이름 → 사용자
  const access = new Map(); // access token → userId
  const refresh = new Map(); // refresh token → { userId, revoked }
  /** 받은 요청 ('GET /users/me (토큰)' 처럼). preflight(OPTIONS)는 적지 않는다 */
  const calls = [];
  let seq = 0;
  const searches = new Map(); // searchId → 그 검색의 버전들 (v1, v2 …)
  const mandates = new Map(); // userId → 등록한 결제 권한 (마지막 것)
  const signings = new Map(); // userId → 서명을 기다리는 권한의 요청 번호와 조건
  const autoSignings = new Map(); // userId → 자동 결제의 서명 요청 번호와 조건. 한 번 쓰면 지운다
  let signingSeq = 0;
  let mandateSeq = 0;
  let autoPaymentOpen = false;
  const autoPayments = []; // 켠 자동 결제. 번호는 켠 순서대로 붙는다
  const watchSignings = new Map(); // userId → 조건부 자동 결제의 서명 요청 번호와 조건
  const priceWatches = []; // 건 조건부 자동 결제. 번호는 건 순서대로 붙는다
  const stepUps = new Map(); // 재확인 토큰 → { userId, action, targetId }. 확인하면 지운다
  const asking = new Map(); // userId → 진행 중인 재확인 { action, targetId }
  const orders = new Map(); // checkoutId → 주문. 여행자는 담지 않는다
  const notices = []; // 적은 알림 { userId, item }. 번호는 적은 순서대로 붙는다
  const readUpTo = new Map(); // userId → 읽은 알림 가운데 가장 큰 번호
  const resets = new Map(); // userId → 패스키 초기화 요청 { requestedAt, availableAt }. 취소하거나 끝내면 지운다
  const resetAsks = []; // 초기화를 요청한 기록 { userId, at }. 취소해도 하루 한도에 남는다
  const passkeys = new Map(); // userId → 등록한 패스키들. 적지 않은 사람은 처음부터 하나 있다
  const registering = new Map(); // userId → 등록을 시작한 때에 첫 패스키였는가
  const cardless = new Set(); // 카드가 지워진 사람

  const passkeysOf = (userId) => passkeys.get(userId) ?? [PASSKEY];
  /** 결제 권한을 폐기하고 카드를 지운다. 초기화를 끝낼 때와 새 첫 패스키를 등록할 때 한다 */
  const removeOldCards = (userId, at) => {
    const saved = mandates.get(userId);
    if (saved?.status === 'ACTIVE') Object.assign(saved, { status: 'REVOKED', revokedAt: iso(at) });
    cardless.add(userId);
  };

  /** priceWatchId: 조건부 자동 결제의 알림이면 그 번호. 응답에는 넣지 않고 이미 적었는지 가릴 때만 쓴다 */
  const addNotice = (userId, { priceWatchId, ...item }) =>
    notices.push({
      userId,
      priceWatchId,
      item: { notificationId: notices.length + 1, searchId: null, ...item },
    });
  /** 그사이 정해진 주문의 결과를 알림으로 적고, 이 사람의 알림을 최근 순으로 준다 */
  const noticesOf = (userId, at) => {
    // 주문의 알림은 주문 번호로, 결제하지 않은 자동 결제의 알림은 검색 번호로, 조건부 자동 결제의 알림은 그 번호로 가린다
    const known = ({ type, checkoutId, searchId = null, priceWatchId }) =>
      notices.some(
        ({ item, priceWatchId: watchId }) =>
          item.type === type &&
          item.checkoutId === checkoutId &&
          item.searchId === searchId &&
          watchId === priceWatchId,
      );
    const mine = (list) => list.filter((x) => x.userId === userId);
    [
      ...mine([...orders.values()]).flatMap((o) => outcomesOf(o, at)),
      ...mine(autoPayments)
        .map(notPaidNotice)
        .filter(Boolean)
        .map((n) => ({ ...n, createdAt: iso(n.createdAt) })),
      ...mine(priceWatches)
        .map((w) => ({ priceWatchId: w.priceWatchId, ...expiredNotice(w, at) }))
        .filter((n) => n.type)
        .map((n) => ({ ...n, createdAt: iso(n.createdAt) })),
    ]
      .filter((n) => !known(n))
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .forEach((n) => addNotice(userId, n));
    return notices
      .filter((n) => n.userId === userId)
      .map(({ item }) => ({ ...item, read: item.notificationId <= (readUpTo.get(userId) ?? 0) }))
      .reverse();
  };

  const issue = (userId) => {
    seq += 1;
    const accessToken = `fake-access-${seq}`;
    const refreshToken = `fake-refresh-${seq}`;
    access.set(accessToken, userId);
    refresh.set(refreshToken, { userId, revoked: false });
    return {
      tokenType: 'Bearer',
      accessToken,
      accessTokenExpiresIn: 1800,
      refreshToken,
      refreshTokenExpiresIn: 10_800,
      sessionExpiresIn: 43_200,
    };
  };
  const me = (u) => ({
    userId: u.userId,
    email: u.email,
    name: u.name,
    pictureUrl: null,
    nickname: u.profile?.nickname ?? null,
    birthYear: u.profile?.birthYear ?? null,
    gender: u.profile?.gender ?? null,
    interests: [...(u.profile?.interests ?? [])].sort(),
    agreements: {
      termsOfService: Boolean(u.profile),
      privacyCollection: Boolean(u.profile),
      marketing: Boolean(u.profile?.marketing),
      marketingAgreedAt: u.profile?.marketing ? u.profile.savedAt : null,
      outdated: [],
      reconsentRequired: false,
    },
    profileCompleted: Boolean(u.profile),
    createdAt: u.createdAt,
  });
  /** 토큰으로 찾은 사람. 없거나 틀렸으면 null */
  const userOf = (bearer) => {
    const userId = access.get(bearer);
    return userId ? [...users.values()].find((u) => u.userId === userId) : null;
  };

  /** 지금 유효한 결제 권한. 폐기됐거나 유효기간(한국 날짜 마지막 날까지)이 지났으면 null */
  const mandateOf = (userId, at) => {
    const saved = mandates.get(userId);
    return saved?.status === 'ACTIVE' && saved.validUntil >= seoulDate(at) ? saved : null;
  };
  /** 주문 초안을 만들어 둔다. 승인하기 전에는 GET /checkouts/{id} 도 이 초안을 그대로 준다 */
  const keepDraft = (search, picked, mandate, at) => {
    const c = combinationOf(search);
    const { flight, stay } = c;
    const trip = tripOf(c);
    const safeUntil = plusMonths(trip.flight.outbound.arrivingAt.slice(0, 10), 6);
    const item = (merchantId, category, title, amount) => ({
      merchantId,
      category,
      title,
      amount,
      searchedAmount: amount,
    });
    const flightNos = `${flight.outboundFlightNo} · ${flight.inboundFlightNo}`;
    const checkoutId = orders.size + 1;
    const expiresAt = at + 600_000;
    const items = [
      item(
        'A',
        'FLIGHT',
        `${flight.airlineName} ${flightNos} (${flight.passengerCount}명)`,
        c.flightAmount,
      ),
      item('B', 'STAY', `${stay.hotelName} ${stay.nights}박 · ${stay.roomType}`, c.stayAmount),
    ];
    const draft = {
      checkoutId,
      status: 'DRAFT',
      orderName: `${flight.airlineName} 항공권 · ${stay.hotelName} ${stay.nights}박`,
      items,
      totalAmount: c.totalAmount,
      currency: 'KRW',
      priceChanged: false,
      passkeyRequired: mandate.approvalMode !== 'AUTO_WITHIN_LIMIT',
      expiresAt: iso(expiresAt),
      card: { cardCompany: CARD.cardCompany, cardLast4: CARD.cardLast4 },
      travelers: picked.map((t) => ({
        travelerId: t.travelerId,
        nameKo: t.nameKo,
        familyName: t.familyName,
        givenName: t.givenName,
        passportNumberMasked: t.passport.numberMasked,
        passportExpiresSoon: expiresBefore(t, safeUntil),
      })),
    };
    orders.set(checkoutId, {
      checkoutId,
      userId: search.userId,
      searchId: search.searchId,
      versionNo: search.versionNo,
      mandateId: mandate.mandateId,
      totalAmount: c.totalAmount,
      trip,
      createdAt: at,
      expiresAt,
      draft,
    });
    return draft;
  };

  /** 끝나지 않은 자동 결제. 회원마다 하나뿐이다 */
  const waitingOf = (userId) =>
    autoPayments.find((p) => p.userId === userId && autoPaymentActive(p));
  const putAutoPayment = (next) => (autoPayments[next.autoPaymentId - 1] = next);
  /** 자동 결제가 기대는 검색 · 견적 · 주문 (AutoPaymentPreparer · AutoPaymentPayer). 금액 한도와 예산은 보지 않는다 */
  const autoWorld = (at) => ({
    searchOf: (p) => phase(searches.get(p.searchId)[p.versionNo - 1], at),
    quote({ userId, searchId, versionNo, travelerIds }, when) {
      const mandate = mandateOf(userId, when);
      if (mandate?.approvalMode !== 'AUTO_AFTER_NOTICE') return 'MANDATE_UNAVAILABLE';
      if (bookedOf(userId, when)) return 'DATE_CONFLICT';
      if (travelerIds.length !== TRIP.adultCount) return 'TRAVELER_COUNT_MISMATCH';
      const picked = travelerIds.map((id) => TRAVELERS.find((t) => t.travelerId === id));
      const search = searches.get(searchId)[versionNo - 1];
      const { checkoutId, orderName, totalAmount, currency, card } = keepDraft(
        search,
        picked,
        mandate,
        when,
      );
      const amount = totalAmount;
      return { checkoutId, orderName, amount, searchedAmount: amount, currency, card };
    },
    approve({ userId, checkoutId }, when) {
      const order = orders.get(checkoutId);
      const mandate = mandateOf(userId, when);
      if (order.expiresAt <= when) return 'QUOTE_EXPIRED';
      if (mandate?.approvalMode !== 'AUTO_AFTER_NOTICE' || mandate.mandateId !== order.mandateId) {
        return 'MANDATE_UNAVAILABLE';
      }
      const running = [...orders.values()].some(
        (o) => o.userId === userId && checkoutProgress(o, when).status === 'IN_PROGRESS',
      );
      if (running) return 'OTHER_PAYMENT_RUNNING';
      if (bookedOf(userId, when)) return 'DATE_CONFLICT';
      order.approvedAt = when;
      order.autoPaid = true;
      return null;
    },
    outcomeOf({ checkoutId }) {
      const { finishedAt } = checkoutProgress(orders.get(checkoutId), at);
      return (
        finishedAt && {
          status: 'COMPLETED',
          reason: null,
          charge: 'PAID',
          endedAt: Date.parse(finishedAt),
        }
      );
    },
  });
  /** 확정된 여행이 있는가. 이 서버의 여행은 모두 같은 날짜라 하나라도 있으면 날짜가 겹친다 */
  const bookedOf = (userId, at) =>
    [...orders.values()].some(
      (o) => o.userId === userId && tripStatus(checkoutProgress(o, at)) === 'CONFIRMED',
    );
  /** 자동 결제에 그사이 일어났어야 할 일을 적는다. 요청을 받을 때마다 부른다 */
  const settleAutoPayments = () => {
    const at = now();
    for (const p of autoPayments.filter(autoPaymentActive)) {
      putAutoPayment(advanced(p, at, autoWorld(at)));
    }
  };

  /** 사용자가 다른 일을 해서 멈춘다. searchId 를 주면 그 검색의 것만 멈춘다. 결제를 시작했으면 그대로 둔다 */
  const stopAutoPayment = (userId, reason, searchId) => {
    const waiting = waitingOf(userId);
    if (!waiting || (searchId !== undefined && waiting.searchId !== searchId)) return;
    putAutoPayment(stopped(waiting, reason, now()));
  };

  /** 자동 결제를 켤 수 없는 까닭. 켤 수 있으면 null (AutoPaymentReservationService.requireReady 와 같은 순서) */
  const autoPaymentBlock = (userId, at) => {
    const block = (code, message) => ({ code, message });
    if (!autoPaymentOpen) return block('AUTOPAY503_1', '지금은 자동 결제를 켤 수 없습니다.');
    if (waitingOf(userId)) {
      return block(
        'AUTOPAY409_1',
        '이미 기다리는 자동 결제가 있습니다. 먼저 멈춘 뒤 다시 켜 주세요.',
      );
    }
    const mandate = mandateOf(userId, at);
    if (!mandate) return block(...NO_MANDATE);
    if (mandate.approvalMode !== 'AUTO_AFTER_NOTICE') {
      return block(
        'MANDATE409_2',
        '지금 결제 권한은 자동 결제를 허락하지 않습니다. 폐기하고 자동 결제로 다시 등록해 주세요.',
      );
    }
    if (!mandate.allowFlight || !mandate.allowStay) {
      return block('MANDATE422_1', '결제 권한에서 허용하지 않은 항목이 있습니다.');
    }
    if (cardless.has(userId)) return block('PAYMENT404_2', '결제수단을 찾을 수 없습니다.');
    return null;
  };

  async function handle(route) {
    const req = route.request();
    const headers = await req.allHeaders();
    const cors = {
      'access-control-allow-origin': headers.origin ?? '*',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers': headers['access-control-request-headers'] ?? '*',
      'access-control-max-age': '600',
      vary: 'Origin',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });

    const path = new URL(req.url()).pathname;
    const bearer = (headers.authorization ?? '').replace(/^Bearer /, '');
    calls.push(`${req.method()} ${path}${bearer ? ' (토큰)' : ''}`);
    settleAutoPayments();
    const send = (status, body) =>
      route.fulfill({
        status,
        headers: { ...cors, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const ok = (result) =>
      send(200, { isSuccess: true, code: 'COMMON200', message: '성공했습니다.', result });
    const fail = (status, code, message) => send(status, { isSuccess: false, code, message });
    let body = {};
    try {
      body = JSON.parse(req.postData() || '{}');
    } catch {
      body = {};
    }

    switch (`${req.method()} ${path}`) {
      case 'POST /auth/google': {
        if (!body.idToken) return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        const name = /^fake:([a-z]+)$/.exec(body.idToken)?.[1];
        const account = name && ACCOUNTS[name];
        if (!account) return fail(401, 'AUTH401_1', 'Google 인증 정보가 올바르지 않습니다.');
        if (!account.emailVerified) {
          return fail(401, 'AUTH401_2', 'Google 계정 이메일이 인증되지 않았습니다.');
        }
        let user = users.get(name);
        const newUser = !user;
        if (!user) {
          user = { userId: users.size + 1, ...account, createdAt: new Date().toISOString() };
          users.set(name, user);
        }
        return ok({ tokens: issue(user.userId), user: me(user), newUser });
      }
      case 'POST /auth/refresh': {
        const token = refresh.get(body.refreshToken);
        const invalid = () =>
          fail(401, 'AUTH401_3', 'refresh token이 올바르지 않거나 만료됐습니다.');
        if (!token) return invalid();
        if (token.revoked) {
          // 이미 쓴 토큰이 다시 왔다: 탈취로 보고 그 사람의 refresh token 을 모두 폐기한다
          for (const t of refresh.values()) if (t.userId === token.userId) t.revoked = true;
          return invalid();
        }
        token.revoked = true;
        return ok(issue(token.userId));
      }
      case 'POST /auth/logout': {
        const token = refresh.get(body.refreshToken);
        if (token) token.revoked = true;
        return send(200, { isSuccess: true, code: 'COMMON200', message: '성공했습니다.' });
      }
      case 'GET /payment-methods':
      case 'POST /mandates/signing-options':
      case 'POST /mandates':
      case 'GET /mandates/me': {
        const userId = access.get(bearer);
        if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
        if (path === '/payment-methods') {
          return ok({
            customerKey: `tp_cus_flow_${userId}`,
            paymentMethods: cardless.has(userId) ? [] : [CARD],
          });
        }
        const { email, name } = [...users.values()].find((u) => u.userId === userId);
        if (path === '/mandates/me') {
          const mandate = mandateOf(userId, now());
          return ok({ registered: mandate !== null, mandate });
        }
        if (path === '/mandates') {
          const signing = signings.get(userId);
          const signed =
            signing !== undefined &&
            body.signingRequestId === signing.requestId &&
            body.credential?.id === 'flow';
          if (!signed) return fail(400, 'MANDATE400_2', '서명을 확인하지 못했습니다.');
          const term = mandateTerm(now());
          mandateSeq += 1;
          const result = {
            mandateId: mandateSeq,
            mandateNo: `TP-M-${term.validFrom.slice(2).replaceAll('-', '')}${String(mandateSeq).padStart(2, '0')}`,
            holderName: name,
            paymentMethod: { paymentMethodId: 1, cardCompany: '목업카드', cardLast4: '4821' },
            ...signing.terms,
            ...term,
            status: 'ACTIVE',
            signedAt: iso(now()),
            revokedAt: null,
            monthlyUsedAmount: 0,
          };
          mandates.set(userId, result);
          signings.delete(userId);
          return send(201, {
            isSuccess: true,
            code: 'COMMON201',
            message: '생성했습니다.',
            result,
          });
        }
        const { perPaymentLimit, monthlyLimit, termType, approvalMode } = body;
        const { allowFlight, allowStay, allowExperience } = body;
        // 새로 준비하면 앞서 준비한 서명은 쓸 수 없다
        signingSeq += 1;
        const requestId = `msr_flow_${signingSeq}`;
        signings.set(userId, {
          requestId,
          terms: {
            perPaymentLimit,
            monthlyLimit,
            allowFlight,
            allowStay,
            allowExperience,
            termType,
            approvalMode,
          },
        });
        return ok({
          signingRequestId: requestId,
          document: {
            holderName: name,
            email,
            cardCompany: CARD.cardCompany,
            cardLast4: CARD.cardLast4,
            perPaymentLimit,
            monthlyLimit,
            allowedItems: [
              ...(allowFlight ? ['FLIGHT'] : []),
              ...(allowStay ? ['STAY'] : []),
              ...(allowExperience ? ['EXPERIENCE'] : []),
            ],
            ...mandateTerm(now()),
            approvalMode,
          },
          signedPayload: '{}',
          publicKey: { challenge: 'Zmxvdw', rpId: '127.0.0.1', allowCredentials: [] },
          expiresAt: new Date(now() + 300_000).toISOString(),
        });
      }
      case 'PUT /users/me/profile': {
        if (!bearer) return fail(401, 'COMMON401', '인증이 필요합니다.');
        const user = userOf(bearer);
        if (!user) return fail(401, 'COMMON401_1', 'access token이 올바르지 않거나 만료됐습니다.');
        // 백엔드(UserReqDTO.Profile)와 같은 칸 검사. 실패하면 COMMON400_1 과 칸별 메시지
        const nickname = typeof body.nickname === 'string' ? body.nickname.trim() : '';
        const errors = {};
        if (nickname.length < 2 || nickname.length > 12)
          errors.nickname = '닉네임은 2~12자로 입력해 주세요.';
        if (!Number.isInteger(body.birthYear) || body.birthYear < 1900) {
          errors.birthYear = '출생 연도를 골라 주세요.';
        }
        if (
          body.agreements?.termsOfService !== true ||
          body.agreements?.privacyCollection !== true
        ) {
          errors['agreements.termsOfService'] = '필수 약관에 동의해야 합니다.';
        }
        if (!Array.isArray(body.interests ?? []) || (body.interests ?? []).length > 3) {
          errors.interests = '여행 관심사는 최대 3개까지 고를 수 있습니다.';
        }
        if (Object.keys(errors).length > 0) {
          return send(400, {
            isSuccess: false,
            code: 'COMMON400_1',
            message: '입력값이 올바르지 않습니다.',
            result: errors,
          });
        }
        user.profile = {
          nickname,
          birthYear: body.birthYear,
          gender: body.gender ?? null,
          interests: body.interests ?? [],
          marketing: body.agreements.marketing === true,
          savedAt: new Date().toISOString(),
        };
        return ok(me(user));
      }
      case 'GET /terms':
        if (!userOf(bearer))
          return fail(401, 'COMMON401_1', 'access token이 올바르지 않거나 만료됐습니다.');
        return ok(
          ['TERMS_OF_SERVICE', 'PRIVACY_COLLECTION', 'MARKETING'].map((type) => ({
            type,
            required: type !== 'MARKETING',
            version: 'v1',
          })),
        );
      case 'GET /travelers':
        if (!userOf(bearer))
          return fail(401, 'COMMON401_1', 'access token이 올바르지 않거나 만료됐습니다.');
        return ok({ maxCount: 10, travelers: TRAVELERS });
      case 'GET /users/me': {
        if (!bearer) return fail(401, 'COMMON401', '인증이 필요합니다.');
        const userId = access.get(bearer);
        if (!userId)
          return fail(401, 'COMMON401_1', 'access token이 올바르지 않거나 만료됐습니다.');
        return ok(me([...users.values()].find((u) => u.userId === userId)));
      }
      default:
        if (path === '/searches' || path.startsWith('/searches/')) return searchRoute();
        if (path.startsWith('/step-up/')) return stepUpRoute();
        if (path.startsWith('/passkeys/reset')) return resetRoute();
        if (path === '/passkeys' || path.startsWith('/passkeys/')) return passkeyRoute();
        if (path === '/checkouts' || path.startsWith('/checkouts/')) return checkoutRoute();
        if (path === '/trips' || path.startsWith('/trips/')) return tripRoute();
        if (path.startsWith('/shared-trips/')) return sharedTripRoute();
        if (path === '/payments' || path.startsWith('/notifications')) return historyRoute();
        if (path.startsWith('/auto-payments/')) return autoPaymentRoute();
        if (path.startsWith('/price-watches')) return priceWatchRoute();
        // 권한 증명서(등록한 권한에 서명한 원문을 더해 준다)와 폐기. 없거나 남의 권한이면 MANDATE404_1
        if (['GET', 'DELETE'].includes(req.method()) && /^\/mandates\/\d+$/.test(path)) {
          const userId = access.get(bearer);
          if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
          const saved = mandates.get(userId);
          if (!saved || String(saved.mandateId) !== path.split('/')[2]) {
            return fail(404, 'MANDATE404_1', '결제 권한을 찾을 수 없습니다.');
          }
          if (req.method() === 'DELETE') {
            const closed = saved.status !== 'ACTIVE' || saved.validUntil < seoulDate(now());
            if (closed) return fail(409, 'MANDATE409_1', '이미 폐기되거나 만료된 결제 권한입니다.');
            Object.assign(saved, { status: 'REVOKED', revokedAt: iso(now()) });
            const { mandateId, status, revokedAt } = saved;
            return ok({ mandateId, status, revokedAt });
          }
          return ok({
            ...saved,
            passkeyDeviceName: null,
            signedPayload: '{"holderName":"여행자"}',
          });
        }
        return fail(404, 'COMMON404', '요청한 리소스를 찾을 수 없습니다.');
    }

    /** 재확인 토큰을 쓴다. 이 사람이 이 동작 · 대상에 받은 것이 아니면 false */
    function confirmed(userId, action, targetId) {
      const token = headers['x-step-up-token'];
      const grant = stepUps.get(token);
      stepUps.delete(token);
      return grant?.userId === userId && grant.action === action && grant.targetId === targetId;
    }
    function notConfirmed() {
      return fail(403, 'PASSKEY403_3', '본인 확인이 만료됐습니다. 다시 확인해 주세요.');
    }
    function noPasskey() {
      return fail(403, 'PASSKEY403_1', '등록된 패스키가 없습니다. 패스키를 먼저 등록해 주세요.');
    }

    // 패스키: 목록 · 등록 · 삭제. 방금 로그인한 세션인지(PASSKEY403_4)는 보지 않는다
    function passkeyRoute() {
      const userId = access.get(bearer);
      if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
      const mine = passkeysOf(userId);
      const first = mine.length === 0;
      if (req.method() === 'GET' && path === '/passkeys') return ok({ passkeys: mine });
      if (path === '/passkeys/registration/options') {
        if (!first && !confirmed(userId, 'PASSKEY_REGISTER')) return notConfirmed();
        registering.set(userId, first);
        return ok({
          publicKey: {
            rp: { id: '127.0.0.1', name: 'Trupass' },
            user: { id: 'Zmxvdw', name: 'flow', displayName: 'flow' },
            challenge: 'Zmxvdw',
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
            excludeCredentials: [],
          },
          expiresIn: 300,
        });
      }
      if (path === '/passkeys/registration/verify') {
        const started = registering.get(userId);
        registering.delete(userId);
        // 시작한 뒤 패스키가 생겼거나 모두 없어졌으면 처음부터 다시 해야 한다
        if (started !== first) {
          return fail(400, 'PASSKEY400_1', '확인 시간이 지났습니다. 다시 시도해 주세요.');
        }
        if (body.credential?.id !== 'flow') {
          return fail(400, 'PASSKEY400_2', '패스키를 확인하지 못했습니다.');
        }
        if (first) removeOldCards(userId, now());
        seq += 1;
        const added = { ...PASSKEY, passkeyId: seq + 1, createdAt: iso(now()) };
        passkeys.set(userId, [...mine, added]);
        return send(201, {
          isSuccess: true,
          code: 'COMMON201',
          message: '생성했습니다.',
          result: added,
        });
      }
      const id = path.split('/')[2];
      if (req.method() !== 'DELETE' || !/^\d+$/.test(id)) {
        return fail(404, 'COMMON404', '요청한 리소스를 찾을 수 없습니다.');
      }
      if (!confirmed(userId, 'PASSKEY_DELETE', id)) return notConfirmed();
      passkeys.set(
        userId,
        mine.filter((p) => String(p.passkeyId) !== id),
      );
      registering.delete(userId);
      return send(200, { isSuccess: true, code: 'COMMON200', message: '성공했습니다.' });
    }

    // 패스키 재확인: 옵션을 받은 동작 · 대상에만 쓰는 토큰을 준다
    function stepUpRoute() {
      const userId = access.get(bearer);
      if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
      if (path === '/step-up/options') {
        const targeted = ['CHECKOUT_APPROVE', 'BOOKING_CANCEL', 'PASSKEY_DELETE'];
        const known = targeted.includes(body.action)
          ? /^[1-9]\d*$/.test(body.targetId ?? '')
          : body.action === 'PASSKEY_REGISTER' && body.targetId == null;
        if (!known) return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        if (passkeysOf(userId).length === 0) return noPasskey();
        asking.set(userId, { action: body.action, targetId: body.targetId ?? undefined });
        return ok({
          publicKey: { challenge: 'Zmxvdw', rpId: '127.0.0.1', allowCredentials: [] },
          expiresIn: 300,
        });
      }
      const asked = asking.get(userId);
      asking.delete(userId);
      if (!asked) return fail(400, 'PASSKEY400_1', '확인 시간이 지났습니다. 다시 시도해 주세요.');
      if (body.credential?.id !== 'flow') {
        return fail(400, 'PASSKEY400_2', '패스키를 확인하지 못했습니다.');
      }
      seq += 1;
      const stepUpToken = `flow${seq}`.padEnd(43, 'x');
      stepUps.set(stepUpToken, { userId, ...asked });
      resets.delete(userId); // 패스키로 인증하면 초기화 요청은 저절로 취소된다
      return ok({ stepUpToken, expiresIn: 300 });
    }

    // 패스키를 모두 잃었을 때의 초기화: 요청 → 기다림 → 끝내기. 방금 로그인한 세션인지(PASSKEY403_7)는 보지 않는다
    function resetRoute() {
      const userId = access.get(bearer);
      if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
      const at = now();
      /** 살아 있는 요청. 기한(7일)이 지난 것은 없는 것으로 본다 */
      const open = () => {
        const r = resets.get(userId);
        return r && r.availableAt + 7 * DAY_MS > at ? r : undefined;
      };
      const view = () => {
        const r = open();
        return ok({
          available: true,
          status: !r ? 'NONE' : r.availableAt <= at ? 'READY' : 'WAITING',
          requestedAt: r ? iso(r.requestedAt) : null,
          availableAt: r ? iso(r.availableAt) : null,
          expiresAt: r ? iso(r.availableAt + 7 * DAY_MS) : null,
        });
      };
      const note = (type) => {
        noticesOf(userId, at); // 앞서 정해진 주문의 결과를 먼저 적는다
        const createdAt = iso(at);
        addNotice(userId, { type, subject: '패스키 초기화', checkoutId: null, createdAt });
      };
      switch (`${req.method()} ${path}`) {
        case 'GET /passkeys/reset':
          return view();
        case 'POST /passkeys/reset':
          if (passkeysOf(userId).length === 0) return noPasskey();
          if (!open()) {
            const today = resetAsks.filter((a) => a.userId === userId && a.at > at - DAY_MS);
            if (today.length >= 3) {
              return fail(
                429,
                'PASSKEY429_1',
                '초기화 요청이 많습니다. 하루 뒤에 다시 시도해 주세요.',
              );
            }
            resetAsks.push({ userId, at });
            resets.set(userId, { requestedAt: at, availableAt: at + 3 * DAY_MS });
            note('PASSKEY_RESET_REQUESTED');
          }
          return view();
        case 'DELETE /passkeys/reset':
          resets.delete(userId);
          return view();
        case 'POST /passkeys/reset/complete': {
          const r = open();
          if (!r) {
            return fail(
              404,
              'PASSKEY404_2',
              '진행 중인 패스키 초기화 요청이 없습니다. 다시 요청해 주세요.',
            );
          }
          if (r.availableAt > at) {
            return fail(
              409,
              'PASSKEY409_3',
              '아직 패스키를 초기화할 수 없습니다. 안내한 시각 뒤에 다시 시도해 주세요.',
            );
          }
          removeOldCards(userId, at);
          passkeys.set(userId, []);
          resets.delete(userId);
          note('PASSKEY_RESET_COMPLETED');
          return send(200, { isSuccess: true, code: 'COMMON200', message: '성공했습니다.' });
        }
        default:
          return fail(404, 'COMMON404', '요청한 리소스를 찾을 수 없습니다.');
      }
    }

    // 주문(결제): 초안 → 승인 → 진행 상태. 남의 주문 · 없는 주문은 CHECKOUT404_1
    function checkoutRoute() {
      const userId = access.get(bearer);
      if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
      const at = now();
      const mandate = mandateOf(userId, at);
      const noMandate = () => fail(404, ...NO_MANDATE);
      if (req.method() === 'POST' && path === '/checkouts') {
        const { searchId, versionNo, travelerIds, personalInfoAgreed } = body;
        if (!Array.isArray(travelerIds) || personalInfoAgreed !== true) {
          return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        }
        stopAutoPayment(userId, 'DIRECT_PAYMENT');
        const search = searches.get(searchId)?.find((s) => s.versionNo === versionNo);
        if (search?.userId !== userId) {
          return fail(404, 'SEARCH404_1', '검색을 찾을 수 없습니다.');
        }
        if (phase(search, at).status !== 'COMPLETED') {
          return fail(404, 'COMBINATION404_1', '선택한 조합이 없습니다.');
        }
        const picked = travelerIds.map((id) => TRAVELERS.find((t) => t.travelerId === id));
        if (picked.includes(undefined)) {
          return fail(404, 'TRAVELER404_1', '여행자를 찾을 수 없습니다.');
        }
        const c = combinationOf(search);
        if (picked.length !== c.flight.passengerCount) {
          return fail(400, 'CHECKOUT400_2', '여행자 수가 검색한 인원과 다릅니다.');
        }
        if (picked.some((t) => expiresBefore(t, RETURN))) {
          return fail(400, 'CHECKOUT400_4', '여행이 끝나기 전에 만료되는 여권이 있습니다.');
        }
        if (!mandate) return noMandate();
        const draft = keepDraft(search, picked, mandate, at);
        return send(201, {
          isSuccess: true,
          code: 'COMMON201',
          message: '생성했습니다.',
          result: draft,
        });
      }
      const m = /^\/checkouts\/(\d+)(\/approve|\/cancellation)?$/.exec(path);
      const order = m && orders.get(Number(m[1]));
      if (order?.userId !== userId) return fail(404, 'CHECKOUT404_1', '주문을 찾을 수 없습니다.');
      if (req.method() === 'GET' && !m[2]) return ok(checkoutProgress(order, at));
      const wrongStatus = () =>
        fail(409, 'CHECKOUT409_1', '현재 주문 상태에서 할 수 없는 요청입니다.');
      const target = String(order.checkoutId);
      if (m[2] === '/cancellation') {
        if (checkoutProgress(order, at).status !== 'COMPLETED') return wrongStatus();
        const quote = cancellationQuote(order);
        if (req.method() === 'GET') return ok(quote);
        if (!Number.isInteger(body.refundAmount) || body.refundAmount < 0) {
          return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        }
        if (quote.refundAmount < body.refundAmount) {
          return fail(409, 'CHECKOUT409_8', '환불 금액이 바뀌었습니다. 새 금액을 확인해 주세요.');
        }
        if (!confirmed(userId, 'BOOKING_CANCEL', target)) return notConfirmed();
        order.cancellation = { at, agreed: body.refundAmount, refund: quote.refundAmount };
        return ok(checkoutProgress(order, at));
      }
      if (req.method() === 'POST' && m[2]) {
        stopAutoPayment(userId, 'DIRECT_PAYMENT');
        if (order.approvedAt) return wrongStatus();
        if (order.expiresAt <= at) {
          return fail(
            409,
            'CHECKOUT409_4',
            '견적 유효시간이 지났습니다. 주문을 다시 만들어 주세요.',
          );
        }
        if (!mandate) return noMandate();
        if (mandate.mandateId !== order.mandateId) {
          return fail(409, 'CHECKOUT409_5', '결제 권한이 바뀌었습니다. 주문을 다시 만들어 주세요.');
        }
        const askPasskey = mandate.approvalMode !== 'AUTO_WITHIN_LIMIT';
        if (askPasskey && !confirmed(userId, 'CHECKOUT_APPROVE', target)) return notConfirmed();
        order.approvedAt = at;
        return ok(checkoutProgress(order, at));
      }
      return fail(404, 'COMMON404', '요청한 리소스를 찾을 수 없습니다.');
    }

    /** 이 여행자들로 자동 결제를 켤 수 없으면 그 까닭을 답한다 */
    function autoPaymentRefusal(userId, travelerIds) {
      const blocked = autoPaymentBlock(userId, now());
      // 코드에 상태가 적혀 있다 (MANDATE404_2 → 404)
      if (blocked) {
        return fail(Number(/\d{3}/.exec(blocked.code)[0]), blocked.code, blocked.message);
      }
      if (travelerIds.some((id) => !TRAVELERS.find((t) => t.travelerId === id))) {
        return fail(404, 'TRAVELER404_1', '여행자를 찾을 수 없습니다.');
      }
      return null;
    }

    // 자동 결제: 켤 수 있는지 · 서명 준비 · 멈추기. 닫혀 있으면 켤 수 없는 까닭도 AUTOPAY503_1 이다
    function autoPaymentRoute() {
      // 메일 링크로 멈추기. 로그인하지 않아도 된다
      if (req.method() === 'POST' && path === '/auto-payments/cancel-by-token') {
        if (bearer && !access.get(bearer)) return fail(401, 'COMMON401', '인증이 필요합니다.');
        const { token } = body;
        if (typeof token !== 'string' || !token.trim() || token.length > 100) {
          return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        }
        const mine = autoPayments.find((p) => stopTokenOf(p) === token);
        if (!mine) return fail(404, 'AUTOPAY404_2', '쓸 수 없는 링크입니다.');
        if (['PAYING', 'COMPLETED', 'FAILED'].includes(mine.status)) return fail(...STARTED);
        return ok({ status: putAutoPayment(stopped(mine, 'MAIL_LINK', now())).status });
      }
      const userId = access.get(bearer);
      if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
      const at = now();
      if (req.method() === 'GET' && path === '/auto-payments/me') {
        const pending = waitingOf(userId);
        return ok({
          serverTime: iso(at),
          available: autoPaymentOpen,
          blocked: autoPaymentBlock(userId, at),
          pending: pending ? autoPaymentView(pending) : null,
        });
      }
      // 켤 조건에 서명할 준비. 최대 금액은 결제 권한의 1회 한도다
      if (req.method() === 'POST' && path === '/auto-payments/signing-options') {
        const { flightSentence, staySentence, experienceSentence, travelerIds } = body;
        const { waitMinutes = 3, personalInfoAgreed } = body;
        const count = travelerIds?.length ?? 0;
        const valid =
          flightSentence?.trim() &&
          count >= 1 &&
          count <= 10 &&
          new Set(travelerIds).size === count &&
          Number.isInteger(waitMinutes) &&
          waitMinutes >= 3 &&
          waitMinutes <= 7 &&
          personalInfoAgreed === true;
        if (!valid) return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        const refused = autoPaymentRefusal(userId, travelerIds);
        if (refused) return refused;
        if (passkeysOf(userId).length === 0) return noPasskey();
        signingSeq += 1;
        const requestId = `aps_flow_${signingSeq}`;
        const terms = {
          flightSentence: flightSentence.trim(),
          staySentence: staySentence.trim(),
          experienceSentence: experienceSentence.trim(),
          travelerIds,
          maxAmount: mandateOf(userId, at).perPaymentLimit,
          currency: 'KRW',
          waitMinutes,
        };
        const expiresAt = at + 300_000;
        autoSignings.set(userId, { requestId, terms, expiresAt });
        return ok({
          signingRequestId: requestId,
          terms,
          signedPayload: '{}',
          publicKey: { challenge: 'Zmxvdw', rpId: '127.0.0.1', allowCredentials: [] },
          expiresAt: iso(expiresAt),
        });
      }
      const m = /^\/auto-payments\/(\d+)\/cancel$/.exec(path);
      const found = m && autoPayments[Number(m[1]) - 1];
      if (req.method() !== 'POST' || found?.userId !== userId) {
        return fail(404, 'AUTOPAY404_1', '자동 결제를 찾을 수 없습니다.');
      }
      if (['PAYING', 'COMPLETED', 'FAILED'].includes(found.status)) return fail(...STARTED);
      const next = putAutoPayment(stopped(found, 'USER', at));
      return ok({ serverTime: iso(at), autoPayment: autoPaymentView(next) });
    }

    // 조건부 자동 결제: 서명 준비 · 걸기 · 목록 · 멈추기
    function priceWatchRoute() {
      const userId = access.get(bearer);
      if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
      const at = now();
      const mine = priceWatches.filter((w) => w.userId === userId);
      const refusal = (terms, baseAmount) => {
        if (mine.some((w) => priceWatchView(w, at).active)) {
          return fail(409, 'AUTOPAY409_3', '이미 걸어 둔 조건부 자동 결제가 있습니다.');
        }
        const blocked = autoPaymentBlock(userId, at);
        // 기다리는 자동 결제는 조건부 자동 결제를 막지 않는다
        if (blocked && blocked.code !== 'AUTOPAY409_1') {
          return fail(Number(/\d{3}/.exec(blocked.code)[0]), blocked.code, blocked.message);
        }
        if (!deadlineAllowed(terms.deadline, terms.departureDate, at)) {
          return fail(422, 'AUTOPAY422_2', '기한을 정할 수 없는 날짜입니다.');
        }
        if (terms.targetAmount >= baseAmount) {
          return fail(422, 'AUTOPAY422_1', '목표가는 지금 합계보다 낮아야 합니다.');
        }
        return null;
      };
      const source = (key) => {
        const search = searches.get(key.searchId)?.find((s) => s.versionNo === key.versionNo);
        return search?.userId === userId ? combinationOf(search).totalAmount : null;
      };
      if (req.method() === 'GET' && path === '/price-watches') {
        return ok({
          serverTime: iso(at),
          priceWatches: [...mine].reverse().map((w) => priceWatchView(w, at)),
        });
      }
      if (req.method() === 'POST' && path === '/price-watches/signing-options') {
        const { intervalHours = 12, checkHour = 9, waitMinutes = 3 } = body;
        const { nightPaymentAgreed = false, personalInfoAgreed, travelerIds = [] } = body;
        const baseAmount = source(body);
        const waitOk = Number.isInteger(waitMinutes) && waitMinutes >= 3 && waitMinutes <= 7;
        const travelersOk = travelerIds.length === TRIP.adultCount;
        if (!personalInfoAgreed || !travelersOk || !waitOk || baseAmount === null) {
          return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        }
        const checkTimes = checkTimesOf(intervalHours, checkHour, 17);
        if (atNight(checkTimes) && !nightPaymentAgreed) {
          return fail(422, 'AUTOPAY422_4', '밤에 결제하는 데 동의해 주세요.');
        }
        const terms = {
          searchId: body.searchId,
          versionNo: body.versionNo,
          destination: TRIP.destinationCity,
          departureDate: DEPART,
          returnDate: RETURN,
          targetAmount: body.targetAmount,
          currency: 'KRW',
          deadline: body.deadline,
          travelerIds,
          intervalHours,
          checkTimes,
          waitMinutes,
          nightPaymentAgreed,
        };
        const refused = refusal(terms, baseAmount);
        if (refused) return refused;
        if (passkeysOf(userId).length === 0) return noPasskey();
        signingSeq += 1;
        const requestId = `pws_flow_${signingSeq}`;
        const expiresAt = at + 300_000;
        watchSignings.set(userId, { requestId, terms, baseAmount, expiresAt });
        return ok({
          signingRequestId: requestId,
          terms,
          signedPayload: '{}',
          publicKey: { challenge: 'Zmxvdw', rpId: '127.0.0.1', allowCredentials: [] },
          expiresAt: iso(expiresAt),
        });
      }
      if (req.method() === 'POST' && path === '/price-watches') {
        if (!body?.signingRequestId || !body.credential) {
          return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        }
        // 서명은 한 번만 쓸 수 있다
        const signing = watchSignings.get(userId);
        watchSignings.delete(userId);
        const known = signing && signing.requestId === body.signingRequestId;
        if (!known || signing.expiresAt <= at) {
          return fail(410, 'AUTOPAY410_1', '서명 요청이 만료됐습니다. 다시 시도해 주세요.');
        }
        if (body.credential?.id !== 'flow') {
          return fail(400, 'AUTOPAY400_1', '서명을 확인하지 못했습니다. 다시 서명해 주세요.');
        }
        const { terms, baseAmount } = signing;
        const refused = refusal(terms, baseAmount);
        if (refused) return refused;
        const watch = {
          priceWatchId: priceWatches.length + 1,
          userId,
          terms,
          baseAmount,
          createdAt: at,
          cancelledAt: null,
        };
        priceWatches.push(watch);
        return ok(priceWatchView(watch, at));
      }
      const m = /^\/price-watches\/(\d+)\/cancel$/.exec(path);
      const found = m && mine.find((w) => w.priceWatchId === Number(m[1]));
      if (req.method() !== 'POST' || !found) {
        return fail(404, 'AUTOPAY404_3', '조건부 자동 결제를 찾을 수 없습니다.');
      }
      if (priceWatchView(found, at).active) found.cancelledAt = at;
      return ok(priceWatchView(found, at));
    }

    // 결제 내역 · 알림. 목록을 읽어도 읽음으로 바뀌지 않고, POST /notifications/read 가 그 번호까지 읽은 것으로 한다
    function historyRoute() {
      const userId = access.get(bearer);
      if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
      const at = now();
      const mine = [...orders.values()].filter((o) => o.userId === userId).reverse();
      const unreadCount = () => noticesOf(userId, at).filter((n) => !n.read).length;
      switch (`${req.method()} ${path}`) {
        case 'GET /payments': {
          const paid = mine.filter(
            (o) =>
              checkoutProgress(o, at).steps.find((s) => s.type === 'COLLECT').status !== 'PENDING',
          );
          return ok({ items: paid.map((o) => paymentRow(o, at)), nextBefore: null });
        }
        case 'GET /notifications':
          return ok({ items: noticesOf(userId, at), unreadCount: unreadCount(), nextBefore: null });
        case 'GET /notifications/unread-count':
          return ok({ unreadCount: unreadCount() });
        case 'POST /notifications/read':
          if (!Number.isInteger(body?.upTo) || body.upTo <= 0) {
            return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
          }
          readUpTo.set(userId, Math.max(readUpTo.get(userId) ?? 0, body.upTo));
          return ok({ unreadCount: unreadCount() });
        default:
          return fail(404, 'COMMON404', '요청한 리소스를 찾을 수 없습니다.');
      }
    }

    // 내 여행: 예약이 끝난 주문만 나온다. 여행 번호는 주문 번호와 같다. 없는 여행 · 남의 여행은 TRIP404_1
    function tripRoute() {
      const userId = access.get(bearer);
      if (!userId) return fail(401, 'COMMON401', '인증이 필요합니다.');
      const at = now();
      const booked = [...orders.values()].filter(
        (o) => o.userId === userId && tripStatus(checkoutProgress(o, at)) !== undefined,
      );
      // 검색 결과의 출발일(DEPART)은 늘 앞날이라 지난 여행은 없다
      if (req.method() === 'GET' && path === '/trips') {
        const trips = booked.map((o) => tripDetail(o, at).summary);
        const cancelled = (t) => t.status === 'CANCELLED';
        return ok({
          upcoming: trips.filter((t) => !cancelled(t)),
          past: [],
          cancelled: trips.filter(cancelled),
        });
      }
      const [, id, rest = ''] = /^\/trips\/(\d+)(\/.*)?$/.exec(path) ?? [];
      const order = booked.find((o) => String(o.checkoutId) === id);
      const none = () => fail(404, 'TRIP404_1', '여행을 찾을 수 없습니다.');
      // 취소하는 중이면 문서가 없고, 취소했으면 영수증만 있다
      const status = order && tripStatus(checkoutProgress(order, at));
      const docs = status === 'CANCELLING' ? [] : status === 'CANCELLED' ? [DOCS[0]] : DOCS;
      const cancelling = () =>
        fail(409, 'DOCUMENT409_2', '취소하는 중이라 지금은 문서를 받을 수 없습니다.');
      switch (`${req.method()} ${rest}`) {
        case 'GET ':
          return order ? ok(tripDetail(order, at)) : none();
        case 'GET /calendar':
          if (!order) return none();
          if (status !== 'CONFIRMED') {
            return fail(409, 'TRIP409_1', '예약이 확정된 여행만 캘린더에 담을 수 있습니다.');
          }
          return route.fulfill({
            status: 200,
            headers: cors,
            contentType: 'text/calendar;charset=UTF-8',
            body: calendarFile(tripDetail(order, at), at),
          });
        // 공유 링크: 여행마다 하나다. 여행이 끝나고 7일 뒤까지 열리는데, 여기 여행은 늘 앞날이라 확정됐는지만 본다
        case 'GET /share':
          return order ? ok({ link: shareLink(order, at) }) : none();
        case 'POST /share':
          if (!order) return none();
          if (status !== 'CONFIRMED') {
            return fail(
              409,
              'TRIP409_2',
              '예약이 확정됐고 끝난 지 7일이 지나지 않은 여행만 공유할 수 있습니다.',
            );
          }
          order.shareToken ??= randomBytes(32).toString('base64url');
          return ok(shareLink(order, at));
        case 'DELETE /share':
          if (!order) return none();
          delete order.shareToken;
          return ok(null);
        case 'GET /documents': {
          if (!order) return none();
          const { orderNo } = tripDetail(order, at).summary;
          return ok({
            documents: docs.map(([type, title, suffix]) => ({
              type,
              title,
              fileName: `trupass-${orderNo}-${suffix}.pdf`,
            })),
            mail: mailOf(order, at),
          });
        }
        case 'GET /documents/pdf':
          if (!order) return none();
          if (status === 'CANCELLING') return cancelling();
          if (
            status === 'CANCELLED' &&
            !['RECEIPT', null].includes(new URL(req.url()).searchParams.get('type'))
          ) {
            return fail(409, 'DOCUMENT409_3', '취소한 여행은 결제 영수증만 받을 수 있습니다.');
          }
          return route.fulfill({
            status: 200,
            headers: { ...cors, 'cache-control': 'no-store' },
            contentType: 'application/pdf',
            body: EMPTY_PDF,
          });
        // 보내는 중이면 그 메일을 돌려주고, 아니면 24시간에 5번까지 새로 보낸다
        case 'POST /documents/mail': {
          if (!order) return none();
          if (status === 'CANCELLING') return cancelling();
          if (mailOf(order, at).status === 'PENDING') return ok(mailOf(order, at));
          const resent = (order.mailResentAt ??= []);
          if (resent.filter((t) => t > at - 86_400_000).length >= 5) {
            return fail(429, 'DOCUMENT429_1', '메일은 하루에 5번까지 다시 보낼 수 있습니다.');
          }
          resent.push(at);
          return ok(mailOf(order, at));
        }
        default:
          return fail(404, 'COMMON404', '요청한 리소스를 찾을 수 없습니다.');
      }
    }

    // 공유받은 일정: 로그인하지 않아도 된다. 틀린 토큰을 붙이면 열린 경로여도 401 이고, 없는 링크와 닫힌 링크는 구분하지 않는다
    function sharedTripRoute() {
      if (bearer && !access.has(bearer)) {
        return fail(401, 'COMMON401_1', 'access token이 올바르지 않거나 만료됐습니다.');
      }
      const token = path.slice('/shared-trips/'.length);
      const order = [...orders.values()].find((o) => o.shareToken === token);
      if (!order || !shareLink(order, now())) {
        return fail(404, 'TRIP404_2', '공유가 끝났거나 없는 일정입니다.');
      }
      return ok(sharedTrip(tripDetail(order, now())));
    }

    // 검색: 로그인이 필요하다. 남의 검색 · 없는 버전은 404
    function searchRoute() {
      const userId = access.get(bearer);
      if (!bearer) return fail(401, 'COMMON401', '인증이 필요합니다.');
      if (!userId) return fail(401, 'COMMON401_1', 'access token이 올바르지 않거나 만료됐습니다.');
      if (req.method() === 'POST' && path === '/searches') {
        // (아래에서 버전 1 을 만든다)
        // 항공 문장은 비울 수 없고, 숙소 · 체험 문장은 빈 문자열이 된다 (백엔드 SearchReqDTO.Start)
        const fields = ['flightSentence', 'staySentence', 'experienceSentence'];
        if (
          fields.some((f) => typeof body[f] !== 'string' || body[f].length > 500) ||
          !body.flightSentence.trim()
        ) {
          return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        }
        const running = [...searches.values()]
          .flat()
          .some((s) => s.userId === userId && phase(s, now()).status === 'IN_PROGRESS');
        if (running) {
          return fail(
            409,
            'SEARCH409_1',
            '이미 진행 중인 검색이 있습니다. 끝나거나 취소한 뒤 다시 시작해 주세요.',
          );
        }
        const { autoPayment, ...sentences } = body;
        let signed = null;
        if (autoPayment) {
          if (!autoPayment.signingRequestId || !autoPayment.credential) {
            return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
          }
          // 서명은 한 번만 쓸 수 있고, 서명한 문장으로만 시작한다
          const signing = autoSignings.get(userId);
          autoSignings.delete(userId);
          const known = signing && signing.requestId === autoPayment.signingRequestId;
          if (!known || signing.expiresAt <= now()) {
            return fail(410, 'AUTOPAY410_1', '서명 요청이 만료됐습니다. 다시 시도해 주세요.');
          }
          const same = ['flightSentence', 'staySentence', 'experienceSentence'].every(
            (k) => signing.terms[k] === sentences[k].trim(),
          );
          if (autoPayment.credential?.id !== 'flow' || !same) {
            return fail(400, 'AUTOPAY400_1', '서명을 확인하지 못했습니다. 다시 서명해 주세요.');
          }
          const refused = autoPaymentRefusal(userId, signing.terms.travelerIds);
          if (refused) return refused;
          signed = signing.terms;
        }
        const search = {
          searchId: searches.size + 1,
          versionNo: 1,
          userId,
          ...sentences,
          revisionRequest: null,
          startedAt: now(),
        };
        searches.set(search.searchId, [search]);
        const reserved =
          signed &&
          putAutoPayment({
            autoPaymentId: autoPayments.length + 1,
            ...newAutoPayment({
              userId,
              searchId: search.searchId,
              versionNo: 1,
              travelerIds: signed.travelerIds,
              maxAmount: signed.maxAmount,
              waitMs: signed.waitMinutes * 60_000,
              createdAt: search.startedAt,
            }),
          });
        return ok({
          autoPaymentId: reserved?.autoPaymentId ?? null,
          searchId: search.searchId,
          versionNo: 1,
          status: 'IN_PROGRESS',
          progressStep: 'PARSING',
          startedAt: iso(search.startedAt),
        });
      }
      // 최근 검색: 검색마다 한 줄. 다시 열 버전이 없는 검색(취소만 있는 검색)은 뺀다
      if (req.method() === 'GET' && path === '/searches') {
        const raw = new URL(req.url()).searchParams.get('limit');
        const limit = raw === null ? 5 : Number(raw);
        if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
          return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        }
        const at = now();
        const reopen = [...searches.values()]
          .filter((versions) => versions[0].userId === userId)
          .map((versions) =>
            versions.findLast((s) => ['COMPLETED', 'IN_PROGRESS'].includes(phase(s, at).status)),
          )
          .filter(Boolean)
          .sort((a, b) => b.startedAt - a.startedAt || b.searchId - a.searchId)
          .slice(0, limit);
        return ok(
          reopen.map((s) => {
            const p = phase(s, at);
            // 문장 해석이 끝나기 전에는 목적지 · 일정 · 인원을 모른다
            const known = p.step !== 'PARSING';
            return {
              searchId: s.searchId,
              versionNo: s.versionNo,
              status: p.status,
              flightSentence: s.flightSentence,
              staySentence: s.staySentence,
              experienceSentence: s.experienceSentence,
              destinationText: known ? TRIP.destinationCity : null,
              departureDate: known ? TRIP.departDateFrom : null,
              returnDate: known ? TRIP.returnDate : null,
              nights: known ? TRIP.nights : null,
              adultCount: known ? TRIP.adultCount : null,
              searchedAt: iso(s.startedAt),
            };
          }),
        );
      }
      // 검색 기록 · 수정 요청: /searches/{id}/versions
      const h = /^\/searches\/(\d+)\/versions$/.exec(path);
      if (h) {
        const versions = searches.get(Number(h[1]));
        if (!versions || versions[0].userId !== userId) {
          return fail(404, 'SEARCH404_1', '검색을 찾을 수 없습니다.');
        }
        const latest = versions.at(-1);
        if (req.method() === 'GET') {
          return ok(
            [...versions].reverse().map((s) => {
              const p = phase(s, now());
              return {
                versionNo: s.versionNo,
                status: p.status,
                revisionRequest: s.revisionRequest,
                startedAt: iso(s.startedAt),
                completedAt: p.endedAt ? iso(p.endedAt) : null,
              };
            }),
          );
        }
        if (typeof body.revisionRequest !== 'string' || !body.revisionRequest.trim()) {
          return fail(400, 'COMMON400_1', '입력값이 올바르지 않습니다.');
        }
        if (phase(latest, now()).status === 'IN_PROGRESS') {
          return fail(409, 'SEARCH409_1', '이미 진행 중인 검색이 있습니다.');
        }
        const next = {
          ...latest,
          versionNo: latest.versionNo + 1,
          revisionRequest: body.revisionRequest.trim(),
          startedAt: now(),
          canceledAt: undefined,
          selection: undefined,
          places: undefined,
        };
        versions.push(next);
        stopAutoPayment(userId, 'REVISION_REQUESTED', next.searchId);
        return ok({
          searchId: next.searchId,
          versionNo: next.versionNo,
          status: 'IN_PROGRESS',
          progressStep: 'PARSING',
          startedAt: iso(next.startedAt),
        });
      }
      const m = /^\/searches\/(\d+)\/versions\/(\d+)(\/[a-z-]+(?:\/map-info)?)?$/.exec(path);
      const versions = m && searches.get(Number(m[1]));
      if (!versions || versions[0].userId !== userId) {
        return fail(404, 'SEARCH404_1', '검색을 찾을 수 없습니다.');
      }
      const search = versions.find((s) => s.versionNo === Number(m[2]));
      if (!search) return fail(404, 'SEARCH404_2', '검색 버전을 찾을 수 없습니다.');
      const at = now();
      const p = phase(search, at);
      const parsed = p.step !== 'PARSING';
      const base = {
        searchId: search.searchId,
        versionNo: search.versionNo,
        status: p.status,
        flightSentence: search.flightSentence,
        staySentence: search.staySentence,
        experienceSentence: search.experienceSentence,
        revisionRequest: search.revisionRequest,
        startedAt: iso(search.startedAt),
        completedAt: p.endedAt ? iso(p.endedAt) : null,
      };
      switch (`${req.method()} ${m[3] ?? ''}`) {
        case 'GET /progress':
          return ok({
            ...base,
            progressStep: p.step,
            ...Object.fromEntries(Object.entries(TRIP).map(([k, v]) => [k, parsed ? v : null])),
            flightOfferCount: ['STAY', 'SUMMARY'].includes(p.step) ? 8 : null,
            stayOfferCount: p.step === 'SUMMARY' ? 15 : null,
            providerNames:
              p.status === 'IN_PROGRESS'
                ? ({ FLIGHT: ['Duffel(테스트)'], STAY: ['LiteAPI(샌드박스)'] }[p.step] ?? [])
                : [],
            failureCode: null,
            failureReason: null,
          });
        case 'POST /cancel':
          if (p.status !== 'IN_PROGRESS') return fail(409, 'SEARCH409_2', '이미 끝난 검색입니다.');
          search.canceledAt = at;
          return ok({ searchId: search.searchId, versionNo: search.versionNo, status: 'CANCELED' });
        case 'GET ':
          return ok({
            ...base,
            latest: search.versionNo === versions.at(-1).versionNo,
            changeSummary: search.revisionRequest ? '숙소를 요청에 맞춰 다시 찾았습니다.' : null,
            conditions: parsed
              ? [
                  ['FLIGHT', '구간', '부산 → 오사카 (간사이, 이타미)'],
                  ['FLIGHT', '가는 날', dayText(DEPART)],
                  ['FLIGHT', '오는 날', dayText(RETURN)],
                  ['FLIGHT', '출발 시간대', '저녁 18:00–23:59'],
                  ['FLIGHT', '인원', '성인 2명'],
                  ['FLIGHT', '예산', '제한 없음'],
                  ['STAY', '숙박', '2박'],
                ].map(([category, label, value], i) => ({
                  conditionId: i + 1,
                  category,
                  label,
                  value,
                  note: null,
                  changed: false,
                  sortOrder: i + 1,
                }))
              : [],
            notices: [],
            adultCount: parsed ? 2 : null,
            nights: parsed ? 2 : null,
            budgetAmount: null,
            priceCheckedAt: base.completedAt,
            destinationInfo: parsed ? DESTINATION : null,
          });
        case 'GET /auto-payment': {
          const found = autoPayments.find(
            (a) => a.searchId === search.searchId && a.versionNo === search.versionNo,
          );
          return ok({ serverTime: iso(at), autoPayment: found ? autoPaymentView(found) : null });
        }
        case 'GET /combination':
          if (p.status !== 'COMPLETED') {
            return fail(
              404,
              'COMBINATION404_1',
              '선택한 조합이 없습니다. 검색이 끝난 뒤 다시 확인해 주세요.',
            );
          }
          return ok(combinationOf(search));
        case 'PUT /combination': {
          if (p.status !== 'COMPLETED') {
            return fail(409, 'COMBINATION409_1', '검색이 끝난 뒤에 조합을 바꿀 수 있습니다.');
          }
          const flight = offerFlights().find((f) => f.flightOfferId === body.flightOfferId);
          if (!flight) return fail(400, 'COMBINATION400_1', '선택할 수 없는 항공권입니다.');
          if (!flight.stays.some((x) => x.stayOfferId === body.stayOfferId)) {
            return fail(400, 'COMBINATION400_2', '이 항공권과 함께 고를 수 없는 숙소입니다.');
          }
          if ((body.addonIds ?? []).length) {
            return fail(400, 'COMBINATION400_3', '고를 수 없는 추가 선택입니다.');
          }
          const before = combinationOf(search);
          if (
            before.flight.flightOfferId !== body.flightOfferId ||
            before.stay.stayOfferId !== body.stayOfferId
          ) {
            stopAutoPayment(userId, 'COMBINATION_CHANGED', search.searchId);
          }
          search.selection = { flightOfferId: body.flightOfferId, stayOfferId: body.stayOfferId };
          search.selectedAt = at;
          return ok(combinationOf(search));
        }
        case 'GET /places':
          if (!search.places) return fail(404, 'PLACE404_2', '아직 만든 장소 추천이 없습니다.');
          return ok(placesOf(search));
        case 'POST /places':
          search.places = {
            no: (search.places?.no ?? 0) + 1,
            stay: combinationOf(search).stay,
            revisions: [...(search.places?.revisions ?? []), body?.revisionRequest].filter(Boolean),
            at,
          };
          return ok(placesOf(search));
        case 'GET /places/map-info':
          if (!search.places) return fail(404, 'PLACE404_2', '아직 만든 장소 추천이 없습니다.');
          return ok(MAP_INFO(search.places.no));
        case 'GET /offers':
          return ok({
            searchId: search.searchId,
            versionNo: search.versionNo,
            status: p.status,
            adultCount: 2,
            nights: 2,
            budgetAmount: null,
            currency: 'KRW',
            priceCheckedAt: base.completedAt,
            dataNotice:
              '항공은 Duffel 테스트 모드, 숙소는 LiteAPI 샌드박스 데이터라 가격이 실제 판매가가 아닙니다.',
            notices: [],
            flights: p.status === 'COMPLETED' ? offerFlights() : [],
          });
        default:
          return fail(404, 'COMMON404', '요청한 리소스를 찾을 수 없습니다.');
      }
    }
  }

  return {
    handle,
    calls,
    /** 회원 정보까지 입력한 회원을 미리 만들어 둔다. 로그인하면 바로 새 검색으로 간다 */
    addMember(name) {
      const at = iso(now());
      users.set(name, {
        userId: users.size + 1,
        ...ACCOUNTS[name],
        createdAt: at,
        profile: { nickname: ACCOUNTS[name].name, birthYear: 1994, savedAt: at },
      });
    },
    /** 자동 결제를 연다 (서버의 TRUPASS_AUTO_PAYMENT_ENABLED 를 켠 것처럼) */
    openAutoPayment() {
      autoPaymentOpen = true;
    },
    /** 서버의 시각을 앞당긴다 (자동 결제의 대기 시간을 실제로 기다리지 않게). 되돌릴 수는 없다 */
    skip(ms) {
      ahead += ms;
    },
    /** 지금까지 내준 access token 을 모두 만료시킨다 (30분이 지난 것처럼) */
    expireAccessTokens() {
      access.clear();
    },
    /** 내일 떠나는 여행인 것처럼 출발 전 안내를 적는다. 서버는 10분마다 찾아 여행마다 한 번, 확정된 여행만 알린다 */
    remindTomorrow(checkoutId) {
      const at = now();
      const order = orders.get(checkoutId);
      if (!order || tripStatus(checkoutProgress(order, at)) !== 'CONFIRMED') return;
      const type = 'DEPARTURE_TOMORROW';
      // 앞서 정해진 주문의 결과를 먼저 적는다
      const known = noticesOf(order.userId, at);
      if (known.some((n) => n.type === type && n.checkoutId === checkoutId)) return;
      const subject = tripDetail(order, at).summary.title;
      addNotice(order.userId, {
        type,
        subject,
        checkoutId,
        createdAt: iso(at),
      });
    },
    /** 패스키 초기화를 기다리는 시간(72시간)이 지난 것처럼 만든다 */
    endResetWait() {
      for (const r of resets.values()) r.availableAt = now() - 1000;
    },
    /** 내준 refresh token 을 모두 폐기한다 (다른 기기에서 폐기된 것처럼) */
    revokeAll() {
      for (const t of refresh.values()) t.revoked = true;
    },
    isRevoked(token) {
      return refresh.get(token)?.revoked === true;
    },
  };
}
