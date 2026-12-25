import { http, HttpResponse } from 'msw';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { ApiError } from '@/shared/api/client';
import { prepareMandateSigning, type MandateTerms } from '@/shared/api/mandate';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { mandateSigningMessage } from './messages';

const TERMS: MandateTerms = {
  paymentMethodId: 7,
  perPaymentLimit: 2_000_000,
  monthlyLimit: 5_000_000,
  allowFlight: true,
  allowStay: false,
  allowExperience: true,
  termType: 'SIX_MONTHS',
  approvalMode: 'AUTO_WITHIN_LIMIT',
};
const SIGNING = {
  signingRequestId: 'msr_1',
  document: {
    holderName: '여행자',
    email: 'traveler@example.com',
    cardCompany: '목업카드',
    cardLast4: '12**',
    perPaymentLimit: 2_000_000,
    monthlyLimit: 5_000_000,
    allowedItems: ['FLIGHT', 'EXPERIENCE'],
    validFrom: '2026-12-14',
    validUntil: '2027-06-13',
    approvalMode: 'AUTO_WITHIN_LIMIT',
  },
  signedPayload: '{}',
  publicKey: { challenge: 'abc', rpId: 'localhost', unknownOption: 1 },
  expiresAt: '2026-12-14T00:05:00Z',
};

const respond = (body: object, status = 200) =>
  server.use(http.post('*/mandates/signing-options', () => HttpResponse.json(body, { status })));

describe('결제 권한 서명 준비 (prepareMandateSigning)', () => {
  it('고른 조건을 보내고 권한 증명서와 서명 옵션을 받는다 (Mock API)', async () => {
    const { userId } = signInMock();
    mockDb.addPasskey({ userId, credentialId: 'cred-1', transports: [], backedUp: false });
    const { paymentMethodId } = mockDb.addPaymentMethod({ userId, cardLast4: '4821' });

    const got = await prepareMandateSigning({ ...TERMS, paymentMethodId });

    expect(got.document).toMatchObject({
      cardLast4: '4821',
      perPaymentLimit: 2_000_000,
      allowedItems: ['FLIGHT', 'EXPERIENCE'],
      approvalMode: 'AUTO_WITHIN_LIMIT',
    });
    expect(got.publicKey.allowCredentials?.map((c) => c.id)).toEqual(['cred-1']);
  });

  it('서버가 준 서명 옵션을 고치지 않는다', async () => {
    signInMock();
    respond(ok(SIGNING));
    expect(await prepareMandateSigning(TERMS)).toEqual(SIGNING);
  });

  it.each([
    ['result 없음', undefined],
    ['서명 요청 id 없음', { ...SIGNING, signingRequestId: undefined }],
    ['challenge 없음', { ...SIGNING, publicKey: {} }],
    ['만료 시각이 시각이 아님', { ...SIGNING, expiresAt: '곧' }],
    ['증명서 없음', { ...SIGNING, document: undefined }],
    ['증명서의 한도 없음', { ...SIGNING, document: { ...SIGNING.document, monthlyLimit: null } }],
    ['모르는 승인 방식', { ...SIGNING, document: { ...SIGNING.document, approvalMode: 'BY_AI' } }],
    ['모르는 허용 항목', { ...SIGNING, document: { ...SIGNING.document, allowedItems: ['CAR'] } }],
  ])('응답이 약속한 형식이 아니면 실패로 본다: %s', async (_, result) => {
    signInMock();
    respond(ok(result));
    const error: unknown = await prepareMandateSigning(TERMS).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(mandateSigningMessage(error)).toContain('서명할 내용을 불러오지 못했습니다');
  });
});

describe('서명 준비 실패 안내 (mandateSigningMessage)', () => {
  it.each([
    [400, 'COMMON400_1', '입력한 내용이 올바르지 않습니다'],
    [400, 'MANDATE400_1', '오늘부터 1년 이내'],
    [404, 'PAYMENT404_2', '선택한 카드를 찾을 수 없습니다'],
    [403, 'PASSKEY403_1', '패스키를 먼저 등록해 주세요'],
    [503, 'MANDATE503_1', '지금은 결제 권한을 등록할 수 없습니다'],
  ])('%i %s', async (status, code, text) => {
    signInMock();
    respond(failure(code, ''), status);
    const error: unknown = await prepareMandateSigning(TERMS).catch((e: unknown) => e);
    expect(mandateSigningMessage(error)).toContain(text);
  });

  it('서버에 연결하지 못했으면 그렇게 알린다', async () => {
    signInMock();
    server.use(http.post('*/mandates/signing-options', () => HttpResponse.error()));
    const error: unknown = await prepareMandateSigning(TERMS).catch((e: unknown) => e);
    expect(mandateSigningMessage(error)).toContain('서버에 연결하지 못했습니다');
  });
});
