import { startAuthentication } from '@simplewebauthn/browser';
import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { ApiError } from '@/shared/api/client';
import { prepareMandateSigning } from '@/shared/api/mandate';
import { ceremonyError, fakeAssertion, installFakePasskey } from '@/test/fakePasskey';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { mandateRegisterMessage } from './messages';
import { MandateRegisterError, signMandate } from './register';

vi.mock('@simplewebauthn/browser');

beforeEach(() => {
  installFakePasskey();
});

const SIGNING = {
  signingRequestId: 'msr_1',
  publicKey: {
    challenge: 'abc',
    allowCredentials: [{ id: 'cred-1', type: 'public-key' as const }],
  },
};
const MANDATE = {
  mandateId: 2,
  mandateNo: 'TP-M-26121402',
  holderName: '여행자',
  paymentMethod: { paymentMethodId: 7, cardCompany: '목업카드', cardLast4: '12**' },
  perPaymentLimit: 2_000_000,
  monthlyLimit: 5_000_000,
  allowFlight: true,
  allowStay: false,
  allowExperience: true,
  termType: 'SIX_MONTHS',
  validFrom: '2026-12-14',
  validUntil: '2027-06-13',
  approvalMode: 'AUTO_WITHIN_LIMIT',
  status: 'ACTIVE',
  signedAt: '2026-12-14T00:00:00Z',
  revokedAt: null,
  monthlyUsedAmount: 0,
};

/** 등록 응답을 정하고, 보낸 본문을 모은다 */
function respond(reply: () => Response) {
  const bodies: unknown[] = [];
  server.use(
    http.post('*/mandates', async ({ request }) => {
      bodies.push(await request.json());
      return reply();
    }),
  );
  return bodies;
}

async function failed() {
  const error: unknown = await signMandate(SIGNING).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(MandateRegisterError);
  return error as MandateRegisterError;
}

describe('결제 권한 등록 (signMandate)', () => {
  it('서명을 준비하고 패스키로 서명하면 결제 권한이 등록된다 (Mock API)', async () => {
    const { userId } = signInMock();
    mockDb.addPasskey({ userId, credentialId: 'cred-1', transports: [], backedUp: false });
    const { paymentMethodId } = mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
    const signing = await prepareMandateSigning({
      paymentMethodId,
      perPaymentLimit: 2_000_000,
      monthlyLimit: 5_000_000,
      allowFlight: true,
      allowStay: false,
      allowExperience: true,
      termType: 'SIX_MONTHS',
      approvalMode: 'AUTO_WITHIN_LIMIT',
    });

    expect(await signMandate(signing)).toMatchObject({
      paymentMethod: { paymentMethodId, cardLast4: '4821' },
      allowStay: false,
      termType: 'SIX_MONTHS',
      status: 'ACTIVE',
      revokedAt: null,
    });
    expect(mockDb.mandatesOf(userId)).toHaveLength(1);
  });

  it('서버가 준 옵션으로 패스키 창을 열고, 돌려받은 값을 그대로 보낸다', async () => {
    signInMock();
    const bodies = respond(() => HttpResponse.json(ok(MANDATE), { status: 201 }));

    expect(await signMandate(SIGNING)).toEqual(MANDATE);

    expect(startAuthentication).toHaveBeenCalledExactlyOnceWith({ optionsJSON: SIGNING.publicKey });
    const credential = fakeAssertion(SIGNING.publicKey, 'cred-1');
    expect(bodies).toEqual([{ signingRequestId: 'msr_1', credential }]);
  });

  it('폐기 시각이 빠져 와도 등록된 것으로 본다', async () => {
    signInMock();
    respond(() => HttpResponse.json(ok({ ...MANDATE, revokedAt: undefined }), { status: 201 }));
    expect((await signMandate(SIGNING)).revokedAt).toBeNull();
  });

  it.each([
    ['NotAllowedError', '취소했습니다.'],
    ['SecurityError', '패스키를 확인하지 못했습니다. 서명할 내용을 확인하고 다시 서명해 주세요.'],
  ] as const)('패스키 창에서 멈추면(%s) 등록 요청을 보내지 않는다', async (name, text) => {
    signInMock();
    const bodies = respond(() => HttpResponse.json(ok(MANDATE), { status: 201 }));
    vi.mocked(startAuthentication).mockRejectedValueOnce(ceremonyError(name));

    const error = await failed();

    expect(error.sent).toBe(false);
    expect(mandateRegisterMessage(error)).toContain(text);
    expect(bodies).toEqual([]);
  });

  it.each([
    ['result 없음', undefined],
    ['카드 없음', { ...MANDATE, paymentMethod: null }],
    ['한도 없음', { ...MANDATE, perPaymentLimit: undefined }],
    ['이번 달 결제액이 음수', { ...MANDATE, monthlyUsedAmount: -1 }],
    ['날짜가 아닌 유효기간', { ...MANDATE, validUntil: '2027-02-30' }],
    ['모르는 상태', { ...MANDATE, status: 'PAUSED' }],
  ])('응답이 약속한 형식이 아니면 결과를 모른다고 알린다: %s', async (_, result) => {
    signInMock();
    respond(() => HttpResponse.json(ok(result), { status: 201 }));
    const error = await failed();
    expect(error.sent).toBe(true);
    expect(error.cause).toBeInstanceOf(ApiError);
    expect(mandateRegisterMessage(error)).toContain('등록됐는지 확인하지 못했습니다');
  });

  it('응답을 받지 못했으면 결과를 모른다고 알린다', async () => {
    signInMock();
    respond(() => HttpResponse.error());
    const error = await failed();
    expect(error.sent).toBe(true);
    expect(mandateRegisterMessage(error)).toContain('등록됐는지 확인하지 못했습니다');
  });

  it.each([
    [400, 'MANDATE400_1', '유효기간이 이미 지났습니다'],
    [400, 'MANDATE400_2', '서명을 확인하지 못했습니다'],
    [410, 'MANDATE410_1', '서명할 수 있는 시간이 지났습니다'],
    [404, 'PAYMENT404_2', '선택한 카드를 찾을 수 없습니다'],
    [500, 'MANDATE500_1', '서명 기록을 보관하지 못해'],
    [503, 'MANDATE503_1', '지금은 결제 권한을 등록할 수 없습니다'],
    [500, 'COMMON500', '서버 문구'],
  ])('거절되면 이유를 알린다: %i %s', async (status, code, text) => {
    signInMock();
    respond(() => HttpResponse.json(failure(code, '서버 문구'), { status }));
    const error = await failed();
    expect(error.sent).toBe(true);
    expect(mandateRegisterMessage(error)).toContain(text);
  });
});
