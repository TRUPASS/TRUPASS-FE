import type { Schemas } from '@/shared/api/client';
import { session } from '@/shared/auth/session';
import { env } from '@/shared/lib/env';
import { mockDb } from './db';
import { readyToPay } from '@/test/payApp';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

/** POST /checkouts 의 상태 코드와 본문 */
async function create(changes: Record<string, unknown>) {
  const response = await fetch(`${env.apiBaseUrl}/checkouts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.get()!.accessToken}`,
    },
    body: JSON.stringify({
      searchId: 1,
      versionNo: 1,
      travelerIds: [1, 2],
      personalInfoAgreed: true,
      ...changes,
    }),
  });
  const { code, result } = (await response.json()) as { code: string; result?: unknown };
  return { status: response.status, code, result };
}

describe('POST /checkouts 의 본문 검사', () => {
  // 실제 백엔드에서 받은 답과 같다: 번호 자리에 번호가 아닌 값이 오면 본문을 읽지 못한다
  it.each([
    [{ travelerIds: 1 }],
    [{ travelerIds: 'abc' }],
    [{ travelerIds: {} }],
    [{ travelerIds: ['x'] }],
    [{ searchId: 'x' }],
  ])('%j 는 칸 오류가 아니라 COMMON400 이다', async (changes) => {
    readyToPay();
    expect(await create(changes)).toMatchObject({ status: 400, code: 'COMMON400' });
  });

  it.each([
    [{ travelerIds: null }, 'travelerIds'],
    [{ travelerIds: [] }, 'travelerIds'],
    [{ travelerIds: [null] }, 'travelerIds[0]'],
    [{ travelerIds: [1, 1] }, 'travelerIdsDistinct'],
    [{ personalInfoAgreed: false }, 'personalInfoAgreed'],
  ])('%j 는 COMMON400_1 이고 칸은 %s 다', async (changes, field) => {
    readyToPay();
    const { status, code, result } = await create(changes);
    expect([status, code]).toEqual([400, 'COMMON400_1']);
    expect(Object.keys(result as object)).toEqual([field]);
  });
});

describe('GET /checkouts/{checkoutId}', () => {
  const read = async () => {
    const response = await fetch(`${env.apiBaseUrl}/checkouts/1`, {
      headers: { Authorization: `Bearer ${session.get()!.accessToken}` },
    });
    return ((await response.json()) as { result: Schemas['CheckoutProgress'] }).result;
  };

  it('승인 전이면 만들 때 준 초안을 그대로 다시 준다. 여행자를 고쳐도 초안은 그대로다', async () => {
    readyToPay();
    const { result: made } = await create({});
    mockDb.updateTraveler(2, { givenName: 'MINSOO' });
    const { status, items, draft } = await read();
    expect(status).toBe('DRAFT');
    expect(draft).toEqual(made);
    expect(items).toEqual(draft!.items);
  });

  it('승인했으면 초안은 없고 항목만 준다', async () => {
    readyToPay();
    await create({});
    mockDb.updateCheckout(1, { approvedAt: Date.now() });
    const { status, items, draft } = await read();
    expect([status, items.length, draft]).toEqual(['IN_PROGRESS', 2, null]);
  });
});

describe('POST /checkouts/{checkoutId}/cancellation 의 본문 검사', () => {
  it.each([[{}], [{ refundAmount: null }], [{ refundAmount: -1 }], [{ refundAmount: 0.5 }]])(
    '%j 는 400 이다',
    async (body) => {
      readyToPay();
      const response = await fetch(`${env.apiBaseUrl}/checkouts/1/cancellation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.get()!.accessToken}`,
        },
        body: JSON.stringify(body),
      });
      expect(response.status).toBe(400);
    },
  );
});
