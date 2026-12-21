import { generatePath } from 'react-router';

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
  paying: '/pay/processing',
  complete: '/pay/complete',
  trips: '/trips',
  // 계정: 설정(회원 정보 수정 · 알림 수신 · 탈퇴), 결제수단(카드) 관리, 패스키 등록 · 관리 (로그인해야 볼 수 있다)
  account: '/account',
  paymentMethods: '/account/payment-methods',
  passkeys: '/account/passkeys',
  // 탑승객 · 투숙객(여행자) 관리 (로그인해야 볼 수 있다)
  travelers: '/account/travelers',
  styleguide: '/styleguide',
  // API 연동 뼈대 (Mock API 로 동작한다)
  chat: '/chat',
  packages: '/packages/:requestId',
  approval: '/checkout/:checkoutId/approve',
  checkoutStatus: '/checkout/:checkoutId',
  paymentSuccess: '/payments/success',
  paymentFail: '/payments/fail',
} as const;

export const paths = {
  packages: (requestId: string) => generatePath(routes.packages, { requestId }),
  approval: (checkoutId: string) => generatePath(routes.approval, { checkoutId }),
  checkoutStatus: (checkoutId: string) => generatePath(routes.checkoutStatus, { checkoutId }),
};
