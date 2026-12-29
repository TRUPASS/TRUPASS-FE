import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { mockDb, type MockMandate } from '@/mocks/db';
import type { MockSearch } from '@/mocks/fixtures/search';
import { AutoPayPage } from '@/pages/AutoPayPage';
import { CheckoutPage } from '@/pages/CheckoutPage';
import { CompletePage } from '@/pages/CompletePage';
import { PayingPage } from '@/pages/PayingPage';
import { PriceWatchesPage } from '@/pages/PriceWatchesPage';
import { PriceWatchPage } from '@/pages/PriceWatchPage';
import { TripPage } from '@/pages/TripPage';
import { TripsPage } from '@/pages/TripsPage';
import { signInMock } from './mockSession';
import { newQueryClient, renderWithQuery } from './render';

/** 결제할 수 있는 회원: 패스키 · 카드 · 결제 권한 · 여권 있는 여행자 두 명 · 끝난 검색(1번의 1버전)이 있다 */
export function readyToPay({
  document = {},
  search = {},
  passports = 2,
  passportUntil = '2032-01-01',
}: {
  document?: Partial<MockMandate['document']>;
  search?: Partial<MockSearch>;
  /** 여권이 있는 여행자 수 */
  passports?: number;
  /** 여권 만료일 */
  passportUntil?: string;
} = {}) {
  const user = signInMock();
  const { userId } = user;
  mockDb.addPasskey({
    userId,
    credentialId: 'cred-1',
    transports: ['internal'],
    backedUp: false,
  });
  const { paymentMethodId } = mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
  const sign = (changes: Partial<MockMandate['document']> = document) =>
    mockDb.addMandate(
      {
        userId,
        paymentMethodId,
        termType: 'ONE_YEAR',
        document: {
          holderName: '여행자',
          email: 'traveler@example.com',
          cardCompany: '목업카드',
          cardLast4: '4821',
          perPaymentLimit: 9_000_000,
          monthlyLimit: 20_000_000,
          allowedItems: ['FLIGHT', 'STAY'],
          validFrom: '2026-01-01',
          validUntil: '2099-12-20',
          approvalMode: 'PASSKEY_EVERY_PAYMENT',
          ...changes,
        },
        signedPayload: '{}',
      },
      Date.now(),
    );
  sign();
  const travelers = (['GILDONG', 'MINSU'] as const).map((givenName, i) =>
    mockDb.addTraveler({
      userId,
      self: i === 0,
      nameKo: null,
      familyName: i === 0 ? 'HONG' : 'KIM',
      givenName,
      birthDate: '1994-03-22',
      gender: 'MALE',
      nationality: 'KR',
      passport:
        i < passports
          ? { number: `M1234567${i}`, expiresOn: passportUntil, issuingCountry: 'KR' }
          : null,
    }),
  );
  mockDb.createSearch({
    userId,
    flightSentence: '12월 18일 인천에서 도쿄',
    staySentence: '',
    experienceSentence: '',
    startedAt: Date.now() - 60_000,
    ...search,
  });
  return { user, travelers, sign };
}

/** 결제 화면(확인 · 자동 결제 · 진행 · 완료)과 내 여행을 앱처럼 로그인 관문 안에 그린다 */
export function openPay(path: string, client = newQueryClient()) {
  const gated = (element: React.ReactNode) => <RequireSession>{element}</RequireSession>;
  const router = createMemoryRouter(
    [
      { path: routes.checkout, element: gated(<CheckoutPage />) },
      { path: routes.autoPay, element: gated(<AutoPayPage />) },
      { path: routes.priceWatch, element: gated(<PriceWatchPage />) },
      { path: routes.priceWatches, element: gated(<PriceWatchesPage />) },
      { path: routes.paying, element: gated(<PayingPage />) },
      { path: routes.complete, element: gated(<CompletePage />) },
      { path: routes.trips, element: gated(<TripsPage />) },
      { path: routes.trip, element: gated(<TripPage />) },
      { path: routes.mandate, element: <p>결제 권한 화면</p> },
      { path: routes.results, element: <p>검색 결과 화면</p> },
      { path: routes.login, element: <p>로그인 화면</p> },
    ],
    { initialEntries: [path] },
  );
  return { router, ...renderWithQuery(<RouterProvider router={router} />, client) };
}
