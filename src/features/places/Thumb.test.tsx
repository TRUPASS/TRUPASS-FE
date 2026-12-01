import { fireEvent, render } from '@testing-library/react';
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
