import type { ReactNode } from 'react';
import { cx } from '@/shared/lib/cx';
import { BrandMark } from '@/shared/ui/BrandMark';
import type { BrandKey } from '@/shared/ui/brands';
import { Icon } from '@/shared/ui/Icon';

interface OutLinkProps {
  /** 앞에 붙는 회사 마크 */
  brand?: BrandKey;
  /** 바깥 주소. 주면 새 탭으로 여는 링크가 된다 */
  href?: string;
  className?: string;
  children: ReactNode;
}

/** 바깥 사이트로 이어지는 자리. 주소가 없으면 누를 수 없는 글자로 둔다. */
export function OutLink({ brand, href, className, children }: OutLinkProps) {
  const inner = (
    <>
      {brand && <BrandMark name={brand} size={14} />}
      <span>{children}</span>
      <Icon name="launch" size={14} />
    </>
  );
  if (href) {
    return (
      <a className={cx('lk', className)} href={href} target="_blank" rel="noopener noreferrer">
        {inner}
      </a>
    );
  }
  return <span className={cx('lk', className)}>{inner}</span>;
}
