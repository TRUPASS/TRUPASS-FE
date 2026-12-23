import { http, HttpResponse } from 'msw';
import { ok, failure } from '@/mocks/fixtures/auth';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { server } from '@/test/server';
import { tripDocuments } from '@/test/trips';
import { getTripDocuments, getTripPdf, resendTripMail } from './tripDocuments';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const answer = (result: unknown) =>
  server.use(http.get('*/trips/7/documents', () => HttpResponse.json(ok(result))));
const PENDING = { status: 'PENDING', requestedAt: '2026-12-22T01:32:15Z' };

describe('문서함 응답 읽기', () => {
  beforeEach(() => void signInMock());

  it('mail · sentAt 은 키가 빠져 와도 null 로 본다', async () => {
    const { documents } = tripDocuments();
    answer({ documents });
    expect(await getTripDocuments(7)).toEqual({ documents, held: false, mail: null });
    answer({ documents, mail: PENDING });
    expect((await getTripDocuments(7)).mail).toEqual({ ...PENDING, sentAt: null });
  });

  it('모르는 문서는 빼고, 모르는 메일 상태는 확인하지 못한 것으로 둔다', async () => {
    const { documents } = tripDocuments();
    answer({
      documents: [{ type: 'EXPERIENCE', title: '체험 확정서' }, ...documents],
      mail: { ...PENDING, status: 'BOUNCED' },
    });
    const docs = await getTripDocuments(7);
    expect(docs.documents).toEqual(documents);
    expect(docs.mail?.status).toBe('UNKNOWN');
    answer({ documents, mail: { status: 'SENT' } }); // 요청한 시각이 없다
    expect((await getTripDocuments(7)).mail?.status).toBe('UNKNOWN');
  });

  it('목록이 비었을 때만 확인 중으로 본다. 모르는 문서만 왔으면 확인 중이 아니다', async () => {
    answer({ documents: [], mail: null });
    expect(await getTripDocuments(7)).toMatchObject({ documents: [], held: true });
    answer({ documents: [{ type: 'EXPERIENCE', title: '체험 확정서' }], mail: null });
    expect(await getTripDocuments(7)).toMatchObject({ documents: [], held: false });
  });

  it('아는 문서의 이름이 없거나 목록이 아니면 실패로 본다', async () => {
    answer({ documents: [{ type: 'RECEIPT', title: '결제 영수증' }], mail: null });
    await expect(getTripDocuments(7)).rejects.toMatchObject({ name: 'ApiError' });
    answer({ mail: null });
    await expect(getTripDocuments(7)).rejects.toMatchObject({ name: 'ApiError' });
  });
});

describe('PDF 와 메일 요청', () => {
  it('type 이 없으면 쿼리를 붙이지 않고, PDF 요청의 JSON 오류는 코드와 문구를 읽는다', async () => {
    const { userId } = signInMock();
    const asked: string[] = [];
    server.use(
      http.get('*/trips/7/documents/pdf', ({ request }) => {
        asked.push(new URL(request.url).search);
        return HttpResponse.json(failure('DOCUMENT409_1', '확인 중인 예약입니다.'), {
          status: 409,
        });
      }),
    );
    const held = { status: 409, code: 'DOCUMENT409_1', serverMessage: '확인 중인 예약입니다.' };
    await expect(getTripPdf(7, 'FLIGHT', userId)).rejects.toMatchObject(held);
    await expect(getTripPdf(7, null, userId)).rejects.toMatchObject(held);
    expect(asked).toEqual(['?type=FLIGHT', '']);
  });

  it.each([
    ['PDF 가 아닌 파일', '<html></html>', 'text/html'],
    ['빈 파일', '', 'application/pdf'],
  ])('200 이어도 %s 이면 실패로 본다', async (_, body, type) => {
    const { userId } = signInMock();
    server.use(
      http.get(
        '*/trips/7/documents/pdf',
        () => new HttpResponse(body, { headers: { 'Content-Type': type } }),
      ),
    );
    await expect(getTripPdf(7, null, userId)).rejects.toMatchObject({ name: 'ApiError' });
  });

  it('누른 사람과 지금 로그인한 사람이 다르면 보내지 않는다', async () => {
    const { userId } = signInMock();
    const sent = vi.fn();
    server.use(
      http.all('*/trips/7/documents/*', () => {
        sent();
        return HttpResponse.json(ok(PENDING));
      }),
    );
    signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    await expect(getTripPdf(7, null, userId)).rejects.toMatchObject({
      name: 'AccountChangedError',
    });
    await expect(resendTripMail(7, userId)).rejects.toMatchObject({ name: 'AccountChangedError' });
    expect(sent).not.toHaveBeenCalled();
  });
});
