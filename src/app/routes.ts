export const routes = {
  // 디자인된 화면 (예시 데이터로 채워져 있다)
  landing: '/',
  login: '/login',
  signup: '/signup',
  search: '/search',
  searching: '/search/progress',
  results: '/results',
  places: '/places',
  mandate: '/pay/mandate',
  checkout: '/pay/checkout',
  // 자동 결제의 남은 시간과 결과 (?searchId=…&versionNo=…)
  autoPay: '/pay/auto',
  paying: '/pay/processing',
  complete: '/pay/complete',
  trips: '/trips',
  trip: '/trips/:tripId',
  // 공유받은 일정 (로그인 없이 열린다). token 을 아는 사람은 누구나 보므로 주소를 분석 · 저장소 · 로그에 남기지 않는다
  shared: '/shared/:token',
  // 메일에서 자동 결제 멈추기 (로그인 없이 열린다). 주소는 메일에 들어 있어 바꿀 수 없다. # 뒤의 토큰을 분석 · 저장소 · 로그에 남기지 않는다
  stopAutoPay: '/auto-payment/stop',
  // 결제 내역 · 알림 (로그인해야 볼 수 있다). /payments/success · fail 은 아래의 토스 주소다
  payments: '/payments',
  notifications: '/notifications',
  // 계정: 설정(회원 정보 수정 · 알림 수신 · 탈퇴), 결제수단(카드) 관리, 패스키 등록 · 관리 (로그인해야 볼 수 있다)
  account: '/account',
  paymentMethods: '/account/payment-methods',
  passkeys: '/account/passkeys',
  // 탑승객 · 투숙객(여행자) 관리 (로그인해야 볼 수 있다)
  travelers: '/account/travelers',
  // 약관 · 개인정보 처리방침 (로그인 없이 열린다)
  terms: '/terms',
  privacy: '/privacy',
  paymentTerms: '/terms/payment',
  marketingTerms: '/terms/marketing',
  styleguide: '/styleguide',
  // 토스 결제창이 돌아오는 주소 (toss.ts 의 successUrl · failUrl)
  paymentSuccess: '/payments/success',
  paymentFail: '/payments/fail',
} as const;
