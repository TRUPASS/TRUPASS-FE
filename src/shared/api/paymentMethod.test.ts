import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { ApiError } from './client';
import { STEP_UP_HEADER } from './passkey';
import { deletePaymentMethod, listPaymentMethods, registerPaymentMethod } from './paymentMethod';

const CARD = {
  paymentMethodId: 7,
  cardCompany: '목업카드',
  cardType: 'CREDIT',
  cardLast4: '12**',
  expiryMonth: 12,
  expiryYear: 2029,
  status: 'ACTIVE',
  linkedToMandate: false,
  createdAt: '2026-12-13T03:04:05Z',
};

/** 서버가 이 result 를 돌려주게 한다 */
const reply = (result: unknown) =>
  server.use(http.get('*/payment-methods', () => HttpResponse.json(ok(result) as object)));

describe('결제수단 목록 조회 (listPaymentMethods)', () => {
  it('로그인 토큰을 실어 내 카드와 고객 키를 받는다', async () => {
    const user = signInMock();
    mockDb.addPaymentMethod({ userId: user.userId, cardLast4: '1111' });
    mockDb.addPaymentMethod({ userId: user.userId, cardLast4: '2222', cardType: 'CHECK' });

    const got = await listPaymentMethods();

    expect(got.customerKey).toMatch(/^tp_cus_/);
    expect(got.paymentMethods.map((m) => [m.cardLast4, m.cardType])).toEqual([
      ['2222', 'CHECK'],
      ['1111', 'CREDIT'],
    ]);
  });

  it('카드가 없으면 빈 배열이다', async () => {
    signInMock();
    expect((await listPaymentMethods()).paymentMethods).toEqual([]);
  });

  it('유효기간이 null 이거나 빠져 있으면 null 로 둔다', async () => {
    signInMock();
    // undefined 인 키는 JSON 에서 빠진다
    const withoutExpiry = { ...CARD, expiryMonth: undefined, expiryYear: undefined };
    reply({
      customerKey: 'tp_cus_1',
      paymentMethods: [{ ...CARD, expiryMonth: null, expiryYear: null }, withoutExpiry],
    });

    for (const method of (await listPaymentMethods()).paymentMethods) {
      expect(method).toEqual({ ...CARD, expiryMonth: null, expiryYear: null });
    }
  });

  it.each([
    ['result 없음', undefined],
    ['고객 키 없음', { paymentMethods: [] }],
    ['목록이 배열이 아님', { customerKey: 'tp_cus_1', paymentMethods: null }],
    ['카드 번호 없음', { customerKey: 'tp_cus_1', paymentMethods: [{ ...CARD, cardLast4: null }] }],
    ['모르는 카드 종류', { customerKey: 'tp_cus_1', paymentMethods: [{ ...CARD, cardType: 'X' }] }],
    [
      '결제 권한 연결 여부 없음',
      { customerKey: 'tp_cus_1', paymentMethods: [{ ...CARD, linkedToMandate: undefined }] },
    ],
  ])('응답이 약속한 형식이 아니면 실패로 본다: %s', async (_name, result) => {
    signInMock();
    reply(result);
    await expect(listPaymentMethods()).rejects.toBeInstanceOf(ApiError);
  });

  it('서버가 거절하면 에러 코드를 담아 던진다', async () => {
    signInMock();
    server.use(
      http.get('*/payment-methods', () =>
        HttpResponse.json(failure('COMMON500', '서버 오류'), { status: 500 }),
      ),
    );
    await expect(listPaymentMethods()).rejects.toMatchObject({ status: 500, code: 'COMMON500' });
  });
});

describe('결제수단 등록 (registerPaymentMethod)', () => {
  const REGISTRATION = { authKey: 'auth-1', customerKey: 'tp_cus_1' };

  it('재확인 토큰은 헤더에, 인증 키와 고객 키는 본문에 실어 보내고 등록한 카드를 받는다', async () => {
    signInMock();
    const seen: unknown[] = [];
    server.use(
      http.post('*/payment-methods', async ({ request }) => {
        seen.push(request.headers.get(STEP_UP_HEADER), await request.json());
        return HttpResponse.json(ok(CARD) as object, { status: 201 });
      }),
    );

    expect(await registerPaymentMethod(REGISTRATION, 'step-up-1')).toEqual(CARD);
    expect(seen).toEqual(['step-up-1', REGISTRATION]);
  });

  it('응답에 카드 정보가 없거나 빠진 값이 있으면 실패로 본다', async () => {
    signInMock();
    for (const result of [undefined, { ...CARD, paymentMethodId: undefined }]) {
      server.use(
        http.post('*/payment-methods', () =>
          HttpResponse.json(ok(result) as object, { status: 201 }),
        ),
      );
      await expect(registerPaymentMethod(REGISTRATION, 'step-up-1')).rejects.toBeInstanceOf(
        ApiError,
      );
    }
  });
});

describe('결제수단 삭제 (deletePaymentMethod)', () => {
  it('카드 번호(id)는 주소에, 재확인 토큰은 헤더에 실어 보낸다', async () => {
    signInMock();
    const seen: unknown[] = [];
    server.use(
      http.delete('*/payment-methods/:id', ({ request, params }) => {
        seen.push(params.id, request.headers.get(STEP_UP_HEADER));
        return HttpResponse.json(ok() as object);
      }),
    );

    await expect(deletePaymentMethod(7, 'step-up-1')).resolves.toBeUndefined();
    expect(seen).toEqual(['7', 'step-up-1']);
  });

  it('서버가 거절하면 에러 코드를 담아 던진다', async () => {
    signInMock();
    server.use(
      http.delete('*/payment-methods/:id', () =>
        HttpResponse.json(failure('PAYMENT409_1', ''), { status: 409 }),
      ),
    );
    await expect(deletePaymentMethod(7, 'step-up-1')).rejects.toMatchObject({
      status: 409,
      code: 'PAYMENT409_1',
    });
  });
});
