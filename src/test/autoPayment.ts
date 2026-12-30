import { http, HttpResponse } from 'msw';
import { failure, ok } from '@/mocks/fixtures/auth';
import type { Schemas } from '@/shared/api/client';
import { server } from './server';

type View = Schemas['AutoPayment'];

/** 1번 검색의 자동 결제. 3분을 세는 중이다 (serverTime 은 03:00:00) */
export const SCHEDULED: View = {
  autoPaymentId: 31,
  searchId: 1,
  versionNo: 1,
  status: 'SCHEDULED',
  reason: null,
  charge: 'NONE',
  checkoutId: 7,
  orderName: '도쿄 2박 3일',
  amount: 912_000,
  searchedAmount: 912_000,
  currency: 'KRW',
  card: { cardCompany: '목업카드', cardLast4: '4821' },
  noticeSentAt: '2026-12-01T02:59:41Z',
  scheduledAt: '2026-12-01T03:02:41Z',
  cancellable: true,
  createdAt: '2026-12-01T02:59:00Z',
  finishedAt: null,
  maxAmount: 2_000_000,
};
export const SERVER_TIME = '2026-12-01T03:00:00Z';

/** 끝난 자동 결제 */
export const ended = (
  status: 'SKIPPED' | 'CANCELLED' | 'FAILED',
  reason: string,
  charge: View['charge'] = 'NONE',
): View => ({
  ...SCHEDULED,
  status,
  reason: reason as View['reason'],
  charge,
  cancellable: false,
  finishedAt: SERVER_TIME,
});

/** 자동 결제 상태 조회가 이 값을 준다. 바꾸면 다음 조회부터 바뀐 값을 준다. failing 이면 조회가 실패한다 */
export function serveAutoPayment(first: View | null, serverTime = SERVER_TIME) {
  const box = { autoPayment: first, serverTime, asked: 0, failing: false };
  server.use(
    http.get('*/searches/:searchId/versions/:versionNo/auto-payment', () => {
      box.asked += 1;
      const { autoPayment, serverTime, failing } = box;
      if (failing) return HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 });
      return HttpResponse.json(ok({ serverTime, autoPayment }));
    }),
  );
  return box;
}

/** 내 자동 결제 조회가 이 값을 준다. 서버가 자동 결제를 닫았어도(available: false) 이미 켠 것은 온다 */
export function servePending(first: View | null) {
  const box = { pending: first, asked: 0, down: false };
  server.use(
    http.get('*/auto-payments/me', () => {
      box.asked += 1;
      if (box.down) return HttpResponse.error();
      const { pending } = box;
      return HttpResponse.json(
        ok({ serverTime: SERVER_TIME, available: false, blocked: null, pending }),
      );
    }),
  );
  return box;
}
