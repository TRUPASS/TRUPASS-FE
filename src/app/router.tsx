import { createBrowserRouter, type RouteObject } from 'react-router';
import { RequireSession } from '@/features/auth/RequireSession';
import { SessionEndGate } from '@/features/auth/SessionEndGate';
import { AccountPage } from '@/pages/AccountPage';
import { AutoPayPage } from '@/pages/AutoPayPage';
import { CheckoutPage } from '@/pages/CheckoutPage';
import { CompletePage } from '@/pages/CompletePage';
import { LandingPage } from '@/pages/LandingPage';
import { LegalPage } from '@/pages/LegalPage';
import { LoginPage } from '@/pages/LoginPage';
import { MandatePage } from '@/pages/MandatePage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { PasskeysPage } from '@/pages/PasskeysPage';
import { PayingPage } from '@/pages/PayingPage';
import { PaymentMethodsPage } from '@/pages/PaymentMethodsPage';
import { PaymentsPage } from '@/pages/PaymentsPage';
import { PlacesPage } from '@/pages/PlacesPage';
import { PriceWatchesPage } from '@/pages/PriceWatchesPage';
import { PriceWatchPage } from '@/pages/PriceWatchPage';
import { ResultsPage } from '@/pages/ResultsPage';
import { SearchingPage } from '@/pages/SearchingPage';
import { SearchPage } from '@/pages/SearchPage';
import { SignupPage } from '@/pages/SignupPage';
import { SharedTripPage } from '@/pages/SharedTripPage';
import { StopByMailPage } from '@/pages/StopByMailPage';
import { StyleGuidePage } from '@/pages/StyleGuidePage';
import { TravelersPage } from '@/pages/TravelersPage';
import { TripPage } from '@/pages/TripPage';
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
  // 디자인된 화면: 랜딩부터 결제 완료 · 내 여행까지. 로그인 없이 화면만 볼 때(off)는 예시 데이터(shared/sample)로 채운다.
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
      {
        path: routes.checkout,
        element: (
          <RequireSession>
            <CheckoutPage />
          </RequireSession>
        ),
      },
      {
        path: routes.autoPay,
        element: (
          <RequireSession>
            <AutoPayPage />
          </RequireSession>
        ),
      },
      {
        path: routes.priceWatch,
        element: (
          <RequireSession>
            <PriceWatchPage />
          </RequireSession>
        ),
      },
      {
        path: routes.paying,
        element: (
          <RequireSession>
            <PayingPage />
          </RequireSession>
        ),
      },
      {
        path: routes.complete,
        element: (
          <RequireSession>
            <CompletePage />
          </RequireSession>
        ),
      },
      {
        path: routes.trips,
        element: (
          <RequireSession>
            <TripsPage />
          </RequireSession>
        ),
      },
      {
        path: routes.trip,
        element: (
          <RequireSession>
            <TripPage />
          </RequireSession>
        ),
      },
      {
        path: routes.payments,
        element: (
          <RequireSession>
            <PaymentsPage />
          </RequireSession>
        ),
      },
      {
        path: routes.priceWatches,
        element: (
          <RequireSession>
            <PriceWatchesPage />
          </RequireSession>
        ),
      },
      {
        path: routes.notifications,
        element: (
          <RequireSession>
            <NotificationsPage />
          </RequireSession>
        ),
      },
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
      { path: routes.shared, element: <SharedTripPage /> },
      { path: routes.stopAutoPay, element: <StopByMailPage /> },
      { path: routes.terms, element: <LegalPage name="service" /> },
      { path: routes.privacy, element: <LegalPage name="privacy" /> },
      { path: routes.paymentTerms, element: <LegalPage name="payment" /> },
      { path: routes.marketingTerms, element: <LegalPage name="marketing" /> },
      { path: routes.styleguide, element: <StyleGuidePage /> },
    ]),
  },
  // 디자인 틀 밖의 화면: 없는 주소
  {
    element: <RootLayout />,
    children: gated([{ path: '*', element: <NotFoundPage /> }]),
  },
]);
