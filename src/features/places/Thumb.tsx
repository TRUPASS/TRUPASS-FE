import { useState } from 'react';
import { cx } from '@/shared/lib/cx';
import { Icon } from '@/shared/ui/Icon';
import type { IconName } from '@/shared/ui/icons';
import type { PhotoCreditView } from './placeView';

/**
 * 사진 자리. 후보를 앞에서부터 불러 보고, 불러오지 못하면 다음 후보로 넘어간다.
 * 후보가 없거나 모두 실패하면 같은 크기의 빈 상자에 아이콘을 둔다.
 * credit 을 주면 그 사진(credit.src)을 보여 주는 동안에만 사진 위에 출처("Google Maps")를 겹친다
 */
export function Thumb({
  srcs,
  className,
  width,
  height,
  icon = 'image',
  credit,
}: {
  srcs: readonly string[];
  className: string;
  width: number;
  height: number;
  icon?: IconName;
  /** Google 지도 사진의 출처. 다른 후보로 넘어갔거나 빈 상자면 표시하지 않는다 */
  credit?: PhotoCreditView;
}) {
  // 다른 사이트의 사진은 없어지거나 외부 링크를 막을 수 있다. 실패한 주소는 건너뛴다
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const src = srcs.find((s) => !failed.has(s));
  if (src) {
    const img = (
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
    if (credit?.src !== src) return img;
    // Google 지도 사진은 약관에 따라 사진과 함께 출처를 보여야 한다. 글자는 번역되지 않게 두고(translate="no"), 올린 사람은 풍선말과 읽어 주는 이름에만 넣는다
    const label = credit.author ? `사진: ${credit.author} · Google Maps` : undefined;
    return (
      <span className={cx(className, 'ph-cr')}>
        {img}
        <a
          className="ph-cr-a"
          href={credit.href}
          target="_blank"
          rel="noopener noreferrer"
          translate="no"
          title={label}
          aria-label={label}
        >
          Google Maps
        </a>
      </span>
    );
  }
  return (
    <span className={cx(className, 'ph-box')} aria-hidden="true">
      <Icon name={icon} size={className === 'rv-ph' ? 16 : 24} />
    </span>
  );
}
