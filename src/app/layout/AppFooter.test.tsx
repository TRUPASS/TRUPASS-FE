import { render, screen } from '@testing-library/react';
import { COMPANY } from '@/features/terms/company';
import { AppFooter } from './AppFooter';

const mode = vi.hoisted(() => ({ authMode: 'off' }));
vi.mock('@/shared/auth/mode', () => mode);

describe('AppFooter', () => {
  it('로그인 없이 보는 예시 화면에서는 요금과 회사 이름이 예시라고 적는다', () => {
    mode.authMode = 'off';
    render(<AppFooter />);
    expect(screen.getByRole('contentinfo')).toHaveTextContent('시안용 예시입니다');
    expect(screen.getByRole('contentinfo')).not.toHaveTextContent('Duffel');
  });

  it('실제로 조회하는 화면에서는 예시라고 하지 않고, 테스트 환경의 요금이라고 적는다', () => {
    mode.authMode = 'google';
    render(<AppFooter />);
    expect(screen.getByRole('contentinfo')).toHaveTextContent(
      '항공권은 Duffel, 숙소는 LiteAPI의 테스트 환경에서 조회합니다. 테스트 환경의 요금이라 실제 요금과 다를 수 있습니다.',
    );
    expect(screen.getByRole('contentinfo')).not.toHaveTextContent('시안용 예시');
  });

  it('로그인을 켠 설정에서도 예시 데이터를 보여 주는 화면이면 조회한 요금이라고 적지 않는다', () => {
    mode.authMode = 'google';
    render(<AppFooter sample />);
    expect(screen.getByRole('contentinfo')).toHaveTextContent('시안용 예시입니다');
    expect(screen.getByRole('contentinfo')).not.toHaveTextContent('Duffel');
  });

  it.each([
    ['이용약관', '/terms'],
    ['개인정보 처리방침', '/privacy'],
    ['전자금융거래 이용약관', '/terms/payment'],
  ])('%s 은 새 탭으로 연다 (적던 내용을 잃지 않는다)', (name, path) => {
    render(<AppFooter />);
    const link = screen.getByRole('link', { name });
    expect(link).toHaveAttribute('href', path);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('고객센터 번호가 정해지지 않았으면 지어내지 않고 "준비 중"이라고 적는다', () => {
    render(<AppFooter />);
    expect(screen.getByText(/고객센터/)).toHaveTextContent(COMPANY.phone ?? '준비 중');
  });

  it('환율 출처 링크를 새 창으로 단다', () => {
    render(<AppFooter />);
    const link = screen.getByRole('link', { name: 'Rates By Exchange Rate API' });
    expect(link).toHaveAttribute('href', 'https://www.exchangerate-api.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});
