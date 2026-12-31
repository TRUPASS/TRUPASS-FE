// 조건부 자동 결제 응답을 덮어쓴다
import { http, HttpResponse } from 'msw';
import { ok } from '@/mocks/fixtures/auth';
import type { Schemas } from '@/shared/api/client';
import { server } from './server';

export const WATCH: Schemas['PriceWatch'] = {
  priceWatchId: 3,
  status: 'WATCHING',
  reason: null,
  sourceSearchId: 1,
  sourceVersionNo: 1,
  destination: '도쿄',
  departureDate: '2026-12-18',
  returnDate: '2026-12-21',
  targetAmount: 820_000,
  currency: 'KRW',
  deadline: '2026-12-15',
  intervalHours: 12,
  checkTimes: ['09:17', '21:17'],
  waitMinutes: 3,
  nightPaymentAgreed: false,
  roundCount: 2,
  lastAmount: 874_000,
  lowestAmount: 861_000,
  lastCheckedAt: '2026-12-03T00:17:20Z',
  nextCheckAt: '2026-12-03T12:17:00Z',
  roundSearchId: 9,
  active: true,
  createdAt: '2026-12-01T03:00:00Z',
  finishedAt: null,
};
/** GET /price-watches 가 이 목록을 준다. 비워 두면 진행 중인 한 건이다 */
export const servePriceWatches = (...list: Partial<Schemas['PriceWatch']>[]) =>
  server.use(
    http.get('*/price-watches', () =>
      HttpResponse.json(
        ok({
          serverTime: '2026-12-03T03:00:00Z',
          priceWatches: (list.length ? list : [{}]).map((changes, i) => ({
            ...WATCH,
            priceWatchId: 30 - i,
            ...changes,
          })),
        }),
      ),
    ),
  );
