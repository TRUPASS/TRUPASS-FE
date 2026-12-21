import { createBrowserRouter, type RouteObject } from 'react-router';
import { RequireSession } from '@/features/auth/RequireSession';
import { SessionEndGate } from '@/features/auth/SessionEndGate';
import { AccountPage } from '@/pages/AccountPage';
import { ApprovalPage } from '@/pages/ApprovalPage';
import { ChatPage } from '@/pages/ChatPage';
import { CheckoutPage } from '@/pages/CheckoutPage';
import { CheckoutStatusPage } from '@/pages/CheckoutStatusPage';
import { CompletePage } from '@/pages/CompletePage';
import { LandingPage } from '@/pages/LandingPage';
import { LoginPage } from '@/pages/LoginPage';
import { MandatePage } from '@/pages/MandatePage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { PackagesPage } from '@/pages/PackagesPage';
import { PasskeysPage } from '@/pages/PasskeysPage';
import { PayingPage } from '@/pages/PayingPage';
import { PaymentFailPage } from '@/pages/PaymentFailPage';
import { PaymentMethodsPage } from '@/pages/PaymentMethodsPage';
import { PaymentSuccessPage } from '@/pages/PaymentSuccessPage';
import { PlacesPage } from '@/pages/PlacesPage';
import { ResultsPage } from '@/pages/ResultsPage';
import { SearchingPage } from '@/pages/SearchingPage';
import { SearchPage } from '@/pages/SearchPage';
import { SignupPage } from '@/pages/SignupPage';
import { StyleGuidePage } from '@/pages/StyleGuidePage';
import { TravelersPage } from '@/pages/TravelersPage';
import { TripsPage } from '@/pages/TripsPage';
import { DesignLayout } from './layout/DesignLayout';
import { forgetScrollOnFreshVisit } from './layout/scrollMemory';
import { RootLayout } from './RootLayout';
import { routes } from './routes';

forgetScrollOnFreshVisit();

// 세션이 끝났을 때 로그인 화면으로 보내는 일은 바깥 틀(둘 중 하나) 안쪽에서 한다: 틀은 그대로 두고 화면만 바꾼다
const gated = (children: RouteObject[]): RouteObject[] => [
  { element: <SessionEndGate />, children },
];

export const router = createBrowserRouter([
  // 디자인된 화면: 랜딩부터 결제 완료 · 내 여행까지. 지금은 예시 데이터(shared/sample)로 채워져 있다.
  {
    element: <DesignLayout />,
    children: gated([
      { path: routes.landing, element: <LandingPage /> },
      { path: routes.login, element: <LoginPage /> },
      { path: routes.signup, element: <SignupPage /> },
      { path: routes.search, element: <SearchPage /> },
      { path: routes.searching, element: <SearchingPage /> },
      { path: routes.results, element: <ResultsPage /> },
      { path: routes.places, element: <PlacesPage /> },
      {
        path: routes.mandate,
        element: (
          <RequireSession>
            <MandatePage />
          </RequireSession>
        ),
      },
      { path: routes.checkout, element: <CheckoutPage /> },
      { path: routes.paying, element: <PayingPage /> },
      { path: routes.complete, element: <CompletePage /> },
      { path: routes.trips, element: <TripsPage /> },
      {
        path: routes.account,
        element: (
          <RequireSession>
            <AccountPage />
          </RequireSession>
        ),
      },
      {
        path: routes.paymentMethods,
        element: (
          <RequireSession>
            <PaymentMethodsPage />
          </RequireSession>
        ),
      },
      {
        path: routes.passkeys,
        element: (
          <RequireSession>
            <PasskeysPage />
          </RequireSession>
        ),
      },
      {
        path: routes.travelers,
        element: (
          <RequireSession>
            <TravelersPage />
          </RequireSession>
        ),
      },
      { path: routes.styleguide, element: <StyleGuidePage /> },
    ]),
  },
  // API 연동 뼈대: Mock API 로 요청 → 패키지 → 승인 → 진행 상태가 이어진다. 위 화면에 API 를 붙이면서 하나씩 합친다.
  {
    element: <RootLayout />,
    children: gated([
      { path: routes.chat, element: <ChatPage /> },
      { path: routes.packages, element: <PackagesPage /> },
      { path: routes.approval, element: <ApprovalPage /> },
      { path: routes.checkoutStatus, element: <CheckoutStatusPage /> },
      { path: routes.paymentSuccess, element: <PaymentSuccessPage /> },
      { path: routes.paymentFail, element: <PaymentFailPage /> },
      { path: '*', element: <NotFoundPage /> },
    ]),
  },
]);
