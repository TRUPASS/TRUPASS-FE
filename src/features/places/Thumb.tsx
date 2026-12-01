import { useState } from 'react';
import { cx } from '@/shared/lib/cx';
import { Icon } from '@/shared/ui/Icon';
import type { IconName } from '@/shared/ui/icons';

/**
 * 사진 자리. 후보를 앞에서부터 불러 보고, 불러오지 못하면 다음 후보로 넘어간다.
 * 후보가 없거나 모두 실패하면 같은 크기의 빈 상자에 아이콘을 둔다
 */
export function Thumb({
  srcs,
  className,
  width,
  height,
  icon = 'image',
}: {
  srcs: readonly string[];
  className: string;
  width: number;
  height: number;
  icon?: IconName;
}) {
  // 다른 사이트의 사진은 없어지거나 외부 링크를 막을 수 있다. 실패한 주소는 건너뛴다
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const src = srcs.find((s) => !failed.has(s));
  if (src) {
    return (
      <img
        key={src}
        className={className}
        src={src}
        width={width}
        height={height}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed((prev) => new Set(prev).add(src))}
      />
    );
  }
  return (
    <span className={cx(className, 'ph-box')} aria-hidden="true">
      <Icon name={icon} size={className === 'rv-ph' ? 16 : 24} />
    </span>
  );
}
