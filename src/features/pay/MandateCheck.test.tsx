import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { mockDb, type MockMandate } from '@/mocks/db';
import { formatKrw } from '@/shared/lib/format';
import { V1 } from '@/shared/sample/data';
import { signInMock } from '@/test/mockSession';
import { server } from '@/test/server';
import { MandateCheck, SampleMandateCheck } from './MandateCheck';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const SEARCH = { searchId: 12, versionNo: 1 };

function renderCheck(
  check = <MandateCheck total={V1.total} items={['FLIGHT', 'STAY']} searchKey={SEARCH} />,
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{check}</MemoryRouter>
    </QueryClientProvider>,
  );
}

type Document = MockMandate['document'];

/** 로그인하고 이 내용으로 결제 권한을 등록해 둔다 */
function registered(changes: Partial<Document> = {}) {
  const { userId } = signInMock();
  const { paymentMethodId } = mockDb.addPaymentMethod({ userId, cardLast4: '4821' });
  return mockDb.addMandate(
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
      signedPayload: '{"holderName":"여행자","perPaymentLimit":9000000}',
    },
    Date.now(),
  );
}

const row = (name: string) => screen.getByRole('row', { name: new RegExp(`^${name}`) });
const toggle = () => screen.getByRole('button', { name: /권한 (보기|접기)/ });

describe('결제 권한 검증 (MandateCheck)', () => {
  it('로그인 없이 화면만 볼 때는 예시 권한으로 그린다', () => {
    renderCheck(<SampleMandateCheck />);
    expect(screen.getByText('5개 항목 모두 통과')).toBeInTheDocument();
    expect(screen.getByText(/권한 증명서 TP-M-26111002/)).toBeInTheDocument();
  });

  it('내 결제 권한의 한도 · 항목 · 유효기간으로 이번 결제를 대조한다', async () => {
    registered();
    renderCheck();
    expect(await screen.findByText('5개 항목 모두 통과')).toBeInTheDocument();
    expect(row('1회 결제 한도')).toHaveTextContent(formatKrw(9_000_000));
    expect(row('1회 결제 한도')).toHaveTextContent(formatKrw(V1.total));
    expect(row('월 누적 한도')).toHaveTextContent(formatKrw(20_000_000));
    expect(row('허용 항목')).toHaveTextContent('항공권, 숙소');
    expect(row('유효기간')).toHaveTextContent('2099.12.20까지');
    expect(row('서명')).toHaveTextContent('여행자, 기기 패스키');
    expect(screen.getByText(/권한 증명서 TP-M-\d{6}01, .* 서명\. 매 결제마다/)).toBeInTheDocument();
  });

  it('서버가 금액을 확정하기 전에는 한도를 대조하지 않는다', async () => {
    registered();
    renderCheck(<MandateCheck total={null} items={['FLIGHT', 'STAY']} searchKey={SEARCH} />);
    await screen.findByRole('table');
    expect(row('1회 결제 한도')).toHaveTextContent('금액 확인 전');
    expect(row('월 누적 한도')).toHaveTextContent('금액 확인 전');
    expect(row('허용 항목')).toHaveTextContent('항공권, 숙소');
    expect(screen.queryByText(/항목 모두 통과/)).toBeNull();
    // 예시 금액이 섞이지 않는다
    expect(screen.queryByText(formatKrw(V1.total))).toBeNull();
  });

  it('한도를 넘거나 허용하지 않은 항목이 있으면 그 줄을 알린다', async () => {
    registered({ perPaymentLimit: V1.total - 1, allowedItems: ['FLIGHT'] });
    renderCheck();
    expect(await screen.findByText('2개 항목 확인 필요')).toBeInTheDocument();
    expect(within(row('1회 결제 한도')).getByText('초과')).toBeInTheDocument();
    expect(within(row('허용 항목')).getByText('허용 안 됨')).toBeInTheDocument();
    expect(within(row('월 누적 한도')).getByText('충족')).toBeInTheDocument();
  });

  it('[권한 보기]를 눌러야 권한 증명서를 받아 펼친다', async () => {
    const asked = vi.fn();
    server.events.on('request:start', ({ request }) => {
      if (/\/mandates\/\d+$/.test(new URL(request.url).pathname)) asked();
    });
    onTestFinished(() => server.events.removeAllListeners());
    registered();
    renderCheck();
    await screen.findByText('5개 항목 모두 통과');
    expect(asked).not.toHaveBeenCalled();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');

    await userEvent.click(toggle());

    const certificate = await screen.findByRole('region', { name: '권한 증명서' });
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(toggle()).toHaveAttribute('aria-controls', certificate.id);
    expect(certificate).toHaveTextContent('목업카드 ···· 4821');
    expect(certificate).toHaveTextContent('2026.01.01 ~ 2099.12.20');
    expect(within(certificate).getByText('유효')).toBeInTheDocument();
    // 서명한 원문은 줄을 나눠 보여 준다
    expect(certificate.querySelector('pre')?.textContent).toBe(
      '{\n  "holderName": "여행자",\n  "perPaymentLimit": 9000000\n}',
    );
    expect(asked).toHaveBeenCalledTimes(1);

    await userEvent.click(toggle());
    expect(screen.queryByRole('region', { name: '권한 증명서' })).toBeNull();
  });

  it('권한 증명서를 받지 못하면 이유를 알리고 다시 시도할 수 있다', async () => {
    registered();
    server.use(
      // 번호로 고른다. '*/mandates/:mandateId' 는 /mandates/me 에도 맞는다
      http.get(
        /\/mandates\/\d+$/,
        () =>
          HttpResponse.json(
            { isSuccess: false, code: 'MANDATE404_1', message: '결제 권한을 찾을 수 없습니다.' },
            { status: 404 },
          ),
        { once: true },
      ),
    );
    renderCheck();
    await screen.findByText('5개 항목 모두 통과');
    await userEvent.click(toggle());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '결제 권한을 찾을 수 없습니다. 결제 권한을 다시 확인해 주세요.',
    );
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByRole('region', { name: '권한 증명서' })).toBeInTheDocument();
  });

  it('유효한 결제 권한이 없으면 등록으로 안내한다', async () => {
    signInMock();
    renderCheck();
    expect(
      await screen.findByText(
        '유효한 결제 권한이 없습니다. 결제하려면 결제 권한을 먼저 등록해 주세요.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '결제 권한 등록' })).toHaveAttribute(
      'href',
      '/pay/mandate?searchId=12&versionNo=1',
    );
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('결제 권한을 확인하지 못하면 다시 시도할 수 있다', async () => {
    registered();
    // 연결 실패는 한 번 더 물어본 뒤에 실패로 본다
    server.use(http.get('*/mandates/me', () => HttpResponse.error()));
    renderCheck();
    expect(await screen.findByRole('alert', {}, { timeout: 4000 })).toHaveTextContent(
      '결제 권한을 확인하지 못했습니다.',
    );
    server.resetHandlers();
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('5개 항목 모두 통과')).toBeInTheDocument();
  });
});
