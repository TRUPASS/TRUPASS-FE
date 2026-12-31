// 검색 결과의 조건부 자동 결제 칸
import { screen, waitFor, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { ok } from '@/mocks/fixtures/auth';
import type { Schemas } from '@/shared/api/client';
import { readyToPay } from '@/test/payApp';
import { renderSearchApp } from '@/test/searchApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const RESULTS = '/results?searchId=1&versionNo=1';
const AUTO = { document: { approvalMode: 'AUTO_AFTER_NOTICE' } } as const;
const PANEL = { name: '조건부 자동 결제' };
const panel = async () => within(await screen.findByRole('region', PANEL));

const WATCH: Schemas['PriceWatch'] = {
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
const serve = (changes: Partial<Schemas['PriceWatch']>) =>
  server.use(
    http.get('*/price-watches', () =>
      HttpResponse.json(
        ok({ serverTime: '2026-12-03T03:00:00Z', priceWatches: [{ ...WATCH, ...changes }] }),
      ),
    ),
  );

it('걸기 전에는 조건을 정하러 가는 버튼을 둔다', async () => {
  readyToPay(AUTO);
  renderSearchApp(RESULTS);
  expect((await panel()).getByRole('link', { name: '목표가 정하기' })).toHaveAttribute(
    'href',
    '/pay/price-watch?searchId=1&versionNo=1',
  );
  expect(mockDb.priceWatchesOf(1)).toEqual([]);
});

it('건 뒤에는 목표가와 최근 · 다음 확인을 한국 시각으로 보여 준다', async () => {
  readyToPay(AUTO);
  serve({});
  renderSearchApp(RESULTS);
  const p = await panel();
  expect(p.getByText('가격 확인 중')).toBeInTheDocument();
  expect(p.getByText('820,000원 이하')).toBeInTheDocument();
  expect(p.getByText(/874,000원/)).toHaveTextContent('874,000원 12.03 09:17');
  expect(p.getByText('12.03 21:17')).toBeInTheDocument();
  // 같은 검색에 건 것이어도 어느 날짜를 찾는지 적는다
  expect(p.getByText('2026.12.18 ~ 12.21')).toBeInTheDocument();
  expect(p.queryByRole('link', { name: '목표가 정하기' })).toBeNull();
});

it('기한 안에 남은 회차가 없으면 기한이 끝나는 때를 다음 확인으로 적지 않는다', async () => {
  readyToPay(AUTO);
  serve({ nextCheckAt: '2026-12-15T15:00:00Z' });
  renderSearchApp(RESULTS);
  const p = await panel();
  expect(p.getByText('없음')).toBeInTheDocument();
  expect(p.queryByText(/12\.16/)).toBeNull();
});

it('목표가에 닿았으면 그 회차의 남은 시간 화면으로 잇는다', async () => {
  readyToPay(AUTO);
  serve({ status: 'BUYING', nextCheckAt: null });
  renderSearchApp(RESULTS);
  expect((await panel()).getByRole('link', { name: '남은 시간 보기' })).toHaveAttribute(
    'href',
    '/pay/auto?searchId=9&versionNo=1',
  );
});

it('자동 결제를 열지 않은 회원에게는 보이지 않고 목록도 묻지 않는다', async () => {
  readyToPay(AUTO);
  let asked = 0;
  let mine = 0;
  server.use(
    http.get('*/auto-payments/me', () => {
      mine += 1;
      return HttpResponse.json(
        ok({ serverTime: '2026-12-03T03:00:00Z', available: false, blocked: null, pending: null }),
      );
    }),
    http.get('*/price-watches', () => {
      asked += 1;
      return HttpResponse.error();
    }),
  );
  renderSearchApp(RESULTS);
  await waitFor(() => expect(mine).toBeGreaterThan(0));
  await screen.findByRole('region', { name: '선택한 조합' });
  expect(screen.queryByRole('region', PANEL)).toBeNull();
  expect(asked).toBe(0);
});
