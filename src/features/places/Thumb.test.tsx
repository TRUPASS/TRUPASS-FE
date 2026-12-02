import { fireEvent, render, screen } from '@testing-library/react';
import { Thumb } from './Thumb';

const A = 'https://img.example/a.jpg';
const B = 'https://img.example/b.jpg';

/** 지금 그린 사진 (없으면 null) */
const imgOf = (container: HTMLElement) => container.querySelector('img');

describe('사진 자리 (Thumb)', () => {
  it('첫 후보를 그리고, 불러오지 못하면 다음 후보로 넘어간다', () => {
    const { container } = render(<Thumb className="pc-ph" srcs={[A, B]} width={112} height={84} />);
    const first = imgOf(container)!;
    expect(first).toHaveAttribute('src', A);
    expect(first).toHaveAttribute('loading', 'lazy');
    expect(first).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(first).toHaveAttribute('width', '112');
    expect(first).toHaveAttribute('height', '84');

    fireEvent.error(first);
    expect(imgOf(container)).toHaveAttribute('src', B);
  });

  it('후보를 모두 불러오지 못하면 같은 크기의 빈 상자를 둔다', () => {
    const { container } = render(<Thumb className="pc-ph" srcs={[A, B]} width={112} height={84} />);
    fireEvent.error(imgOf(container)!);
    fireEvent.error(imgOf(container)!);
    expect(imgOf(container)).toBeNull();
    expect(container.querySelector('.pc-ph.ph-box')).toBeInTheDocument();
  });

  it('후보가 없으면 처음부터 빈 상자다', () => {
    const { container } = render(<Thumb className="rv-ph" srcs={[]} width={48} height={36} />);
    expect(imgOf(container)).toBeNull();
    expect(container.querySelector('.rv-ph.ph-box')).toBeInTheDocument();
  });

  it('후보가 바뀌면 새 후보를 처음부터 불러 본다 (실패한 주소는 계속 건너뛴다)', () => {
    const { container, rerender } = render(
      <Thumb className="pc-ph" srcs={[A]} width={112} height={84} />,
    );
    fireEvent.error(imgOf(container)!);
    expect(imgOf(container)).toBeNull();

    rerender(<Thumb className="pc-ph" srcs={[A, B]} width={112} height={84} />);
    expect(imgOf(container)).toHaveAttribute('src', B);
  });
});

describe('사진 출처 (Thumb credit)', () => {
  const PAGE = 'https://www.google.com/maps/place//data=!3m4!1e2';
  const credit = { src: A, href: PAGE, author: '김여행' };
  const linkOf = (container: HTMLElement) => container.querySelector('a');

  it('출처가 없으면 사진 하나만 그린다 (감싸는 요소도 링크도 없다)', () => {
    const { container } = render(<Thumb className="pc-ph" srcs={[A, B]} width={112} height={84} />);
    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild).toBe(imgOf(container));
    expect(container.querySelector('.ph-cr')).toBeNull();
    expect(linkOf(container)).toBeNull();
  });

  it('출처의 사진을 보여 줄 때는 같은 클래스의 틀 안에 사진과 "Google Maps" 링크를 둔다', () => {
    const { container } = render(
      <Thumb className="pc-ph" srcs={[A, B]} width={112} height={84} credit={credit} />,
    );
    const wrap = container.firstElementChild!;
    expect(container.children).toHaveLength(1);
    expect(wrap.tagName).toBe('SPAN');
    expect(wrap).toHaveClass('pc-ph', 'ph-cr');
    expect(wrap).not.toHaveAttribute('aria-hidden');

    const img = imgOf(container)!;
    expect(img.parentElement).toBe(wrap);
    expect(img).toHaveClass('pc-ph');
    expect(img).toHaveAttribute('src', A);
    expect(img).toHaveAttribute('referrerpolicy', 'no-referrer');

    const link = screen.getByRole('link', { name: '사진: 김여행 · Google Maps' });
    expect(link.parentElement).toBe(wrap);
    expect(link).toHaveTextContent(/^Google Maps$/);
    expect(link).toHaveAttribute('href', PAGE);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveAttribute('translate', 'no');
    expect(link).toHaveAttribute('title', '사진: 김여행 · Google Maps');
  });

  it('올린 사람이 없으면 풍선말 없이 "Google Maps" 만 둔다', () => {
    const { container } = render(
      <Thumb
        className="pc-ph"
        srcs={[A]}
        width={112}
        height={84}
        credit={{ src: A, href: PAGE }}
      />,
    );
    const link = screen.getByRole('link', { name: 'Google Maps' });
    expect(link).toBe(linkOf(container));
    expect(link).not.toHaveAttribute('title');
    expect(link).not.toHaveAttribute('aria-label');
    expect(link).toHaveAttribute('translate', 'no');
  });

  it('출처의 사진을 불러오지 못해 다음 후보로 넘어가면 출처를 지우고 사진 하나만 그린다', () => {
    const { container } = render(
      <Thumb className="pc-ph" srcs={[A, B]} width={112} height={84} credit={credit} />,
    );
    fireEvent.error(imgOf(container)!);
    expect(imgOf(container)).toHaveAttribute('src', B);
    expect(container.firstElementChild).toBe(imgOf(container));
    expect(container.querySelector('.ph-cr')).toBeNull();
    expect(linkOf(container)).toBeNull();

    // 모두 실패하면 빈 상자만 남는다
    fireEvent.error(imgOf(container)!);
    expect(container.querySelector('.pc-ph.ph-box')).toBeInTheDocument();
    expect(linkOf(container)).toBeNull();
  });

  it('보여 주는 사진이 출처의 사진이 아니면 붙이지 않고, 그 사진으로 넘어가면 붙인다', () => {
    const { container } = render(
      <Thumb
        className="pc-ph"
        srcs={[A, B]}
        width={112}
        height={84}
        credit={{ src: B, href: PAGE }}
      />,
    );
    expect(imgOf(container)).toHaveAttribute('src', A);
    expect(linkOf(container)).toBeNull();

    fireEvent.error(imgOf(container)!);
    expect(imgOf(container)).toHaveAttribute('src', B);
    expect(linkOf(container)).toHaveAttribute('href', PAGE);
  });

  it('후보가 없으면 출처가 있어도 빈 상자만 둔다', () => {
    const { container } = render(
      <Thumb className="pc-ph" srcs={[]} width={112} height={84} credit={credit} />,
    );
    expect(container.querySelector('.pc-ph.ph-box')).toBeInTheDocument();
    expect(linkOf(container)).toBeNull();
  });
});
