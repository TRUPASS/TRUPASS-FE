import { screen } from '@testing-library/react';
import { routes } from '@/app/routes';
import { TRIP } from '@/shared/sample/data';
import { openPay } from '@/test/payApp';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'off' }));

describe('내 여행 (로그인 없이 화면만 볼 때)', () => {
  it('예시 일정과 문서함을 보여 준다', async () => {
    openPay(routes.trips);
    expect(await screen.findByRole('heading', { name: TRIP.title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '문서함' })).toBeInTheDocument();
  });

  it('여행 한 건의 주소로 열면 예시가 있는 내 여행으로 간다', async () => {
    const { router } = openPay('/trips/7');
    expect(await screen.findByRole('heading', { name: TRIP.title })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(routes.trips);
  });

  it('결제 완료는 예시 예약 내역을 보여 준다', async () => {
    openPay(routes.complete);
    expect(await screen.findByText(/TP-20261110-0417/, { selector: 'p' })).toBeInTheDocument();
  });
});
