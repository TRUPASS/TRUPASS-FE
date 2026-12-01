import { render, screen } from '@testing-library/react';
import { AppFooter } from './AppFooter';

describe('AppFooter', () => {
  it('환율 출처 링크를 새 창으로 단다', () => {
    render(<AppFooter />);
    const link = screen.getByRole('link', { name: 'Rates By Exchange Rate API' });
    expect(link).toHaveAttribute('href', 'https://www.exchangerate-api.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});
