export const queryKeys = {
  // 검색 한 건의 한 버전에 딸린 것들. 끝 이름을 달리해 서로의 앞부분이 되지 않게 한다
  searchVersion: (searchId: number, versionNo: number) =>
    ['searches', searchId, 'versions', versionNo, 'detail'] as const,
  searchProgress: (searchId: number, versionNo: number) =>
    ['searches', searchId, 'versions', versionNo, 'progress'] as const,
  combination: (searchId: number, versionNo: number) =>
    ['searches', searchId, 'versions', versionNo, 'combination'] as const,
  searchOffers: (searchId: number, versionNo: number) =>
    ['searches', searchId, 'versions', versionNo, 'offers'] as const,
  // 숙소 주변 추천 장소 (가장 최근 추천)
  places: (searchId: number, versionNo: number) =>
    ['searches', searchId, 'versions', versionNo, 'places'] as const,
  // 추천 장소의 평점 · 실제 도보 시간. 유료 호출이라 검색('searches', …)을 다시 읽을 때 따라 부르지 않게 이름을 따로 둔다
  placeMapInfo: (owner: number, searchId: number, versionNo: number, recommendationNo: number) =>
    ['place-map-info', owner, searchId, versionNo, recommendationNo] as const,
  // 검색 기록(버전 목록). 버전들의 앞부분이 되지 않게 'versions' 대신 'history' 로 둔다
  searchHistory: (searchId: number) => ['searches', searchId, 'history'] as const,
  // 새 검색 화면의 최근 검색. 검색 한 건에 딸린 키들('searches', …)의 앞부분이 되지 않게 이름을 따로 둔다
  recentSearches: ['recent-searches'] as const,
  // 내 정보(회원 정보 · 약관 동의). 사람마다 따로 둔다: 다른 사람으로 바뀐 뒤 늦게 온 응답이 그 사람의 값이 되지 않게
  me: (userId: number) => ['me', userId] as const,
  // 약관마다 지금 판
  terms: ['terms'] as const,
  // 내 여행자(탑승객 · 투숙객) 목록과 최대 인원
  travelers: ['travelers'] as const,
  // 내 패스키 목록
  passkeys: ['passkeys'] as const,
  // 패스키 초기화 요청의 상태. 사람마다 따로 둔다. passkeys 를 낡은 것으로 표시하면 함께 다시 읽는다 (패스키를 쓰면 요청이 취소된다)
  passkeyReset: (owner: number) => ['passkeys', 'reset', owner] as const,
  // 내 결제수단(카드) 목록과 고객 키
  paymentMethods: ['payment-methods'] as const,
  // 지금 유효한 내 결제 권한
  myMandate: ['mandates', 'me'] as const,
  // 결제 권한 한 건의 권한 증명서. 내 결제 권한의 앞부분이 되지 않게 이름을 따로 둔다. 한꺼번에 버릴 때는 mandateCertificates 를 쓴다
  mandateCertificates: ['mandate-certificates'] as const,
  mandateCertificate: (mandateId: number) => ['mandate-certificates', mandateId] as const,
  // 내 자동 결제(켤 수 있는지 · 기다리는 것). 사람마다 따로 둔다. 한꺼번에 낡은 것으로 표시할 때는 autoPayments 를 쓴다
  autoPayments: ['auto-payments'] as const,
  myAutoPayment: (owner: number) => ['auto-payments', 'me', owner] as const,
  searchAutoPayment: (owner: number, searchId: number, versionNo: number) =>
    ['auto-payments', 'search', owner, searchId, versionNo] as const,
  // 내 조건부 자동 결제 목록. 사람마다 따로 둔다. 한꺼번에 낡은 것으로 표시할 때는 priceWatches 를 쓴다
  priceWatches: ['price-watches'] as const,
  priceWatchList: (owner: number) => ['price-watches', owner] as const,
  // 주문 한 건의 진행 상태
  checkout: (checkoutId: number) => ['checkouts', checkoutId] as const,
  // 결제 확인에서 쓰는 주문 초안(금액 · 카드 · 여행자). 버리면 지우고, 승인한 뒤에도 카드를 읽도록 진행 상태와 따로 둔다
  checkoutDraft: (checkoutId: number) => ['checkout-drafts', checkoutId] as const,
  // 예약 취소 환불 견적. 창을 열 때마다 새로 받는다. 사람마다 따로 둔다
  cancellationQuote: (owner: number, checkoutId: number) =>
    ['cancellation-quotes', owner, checkoutId] as const,
  // 내 여행. 목록과 상세를 한꺼번에 낡은 것으로 표시할 때는 trips 를 쓴다
  trips: ['trips'] as const,
  tripList: ['trips', 'list'] as const,
  trip: (tripId: number) => ['trips', 'detail', tripId] as const,
  // 여행 문서함(문서 목록 · 메일 상태). PDF 는 담지 않는다. 취소한 뒤의 문서함은 따로 둔다:
  // 취소하기 전에 받은 확정서와 확정 메일을 취소한 여행의 것으로 보여 주지 않게 한다
  tripDocuments: (tripId: number, cancelled: boolean) =>
    ['trips', 'documents', tripId, cancelled ? 'cancelled' : 'booked'] as const,
  // 여행 일정 공유 링크. 사람마다 따로 둔다. 내 여행을 낡은 것으로 표시하면 함께 다시 읽는다 (확정이 아니게 되면 링크도 닫힌다)
  tripShare: (owner: number, tripId: number) => ['trips', 'share', owner, tripId] as const,
  // 공유받은 일정. 링크를 아는 사람의 화면이라 로그인한 사람과 상관없다
  sharedTrip: (token: string) => ['shared-trips', token] as const,
  // 결제 내역. 사람마다 따로 둔다. 한꺼번에 낡은 것으로 표시할 때는 payments 를 쓴다
  payments: ['payments'] as const,
  paymentList: (owner: number) => ['payments', owner] as const,
  // 알림 목록과 읽지 않은 수. 사람마다 따로 둔다. 한꺼번에 낡은 것으로 표시할 때는 notifications 를 쓴다
  notifications: ['notifications'] as const,
  notificationList: (owner: number) => ['notifications', 'list', owner] as const,
  unreadCount: (owner: number) => ['notifications', 'unread', owner] as const,
};
