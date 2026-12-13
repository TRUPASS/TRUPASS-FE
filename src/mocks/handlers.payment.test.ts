import type { Schemas } from '@/shared/api/client';
import { env } from '@/shared/lib/env';
import { session } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { mockDb } from './db';
import { handlers } from './handlers';

interface Reply {
  status: number;
  code: string;
  result?: Schemas['PaymentMethodList'];
}

/** Mock API 에서 결제수단 목록을 조회한다 */
async function list(token = session.get()?.accessToken): Promise<Reply> {
  const response = await fetch(`${env.apiBaseUrl}/payment-methods`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { ...((await response.json()) as Omit<Reply, 'status'>), status: response.status };
}

it.each(['/account/payment-methods', '/account/passkeys'])(
  '이름이 API 와 같은 화면 주소(%s)는 가로채지 않는다',
  async (path) => {
    const request = new Request(`http://localhost:5173${path}`);
    const matched = await Promise.all(handlers.map((h) => h.test({ request })));
    expect(matched).not.toContain(true);
  },
);

describe('Mock 결제수단 목록 (GET /payment-methods)', () => {
  it('로그인하지 않았으면 401 COMMON401', async () => {
    expect(await list()).toMatchObject({ status: 401, code: 'COMMON401' });
  });

  it('카드가 없으면 빈 배열이고, 고객 키는 다시 조회해도 같다', async () => {
    signInMock();

    const first = await list();
    expect(first).toMatchObject({ status: 200, code: 'COMMON200' });
    expect(first.result?.paymentMethods).toEqual([]);
    expect(first.result?.customerKey).toMatch(/^tp_cus_/);
    expect((await list()).result?.customerKey).toBe(first.result?.customerKey);
  });

  it('내 카드만 최근 등록 순으로 주고, 삭제한 카드는 뺀다', async () => {
    const other = signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    const me = signInMock();
    mockDb.addPaymentMethod({ userId: me.userId, cardLast4: '1111', linkedToMandate: true });
    mockDb.addPaymentMethod({ userId: other.userId, cardLast4: '2222' });
    mockDb.addPaymentMethod({ userId: me.userId, cardLast4: '3333', status: 'DELETED' });
    mockDb.addPaymentMethod({ userId: me.userId, cardLast4: '4444', cardType: 'CHECK' });

    const cards = (await list()).result?.paymentMethods ?? [];

    expect(cards.map((c) => c.cardLast4)).toEqual(['4444', '1111']);
    expect(cards[0]).toMatchObject({ cardType: 'CHECK', linkedToMandate: false });
    expect(cards[1]).toMatchObject({ cardType: 'CREDIT', linkedToMandate: true });
    expect(cards[0]).not.toHaveProperty('userId');
  });
});
