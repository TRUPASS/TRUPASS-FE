import { BrandSource } from '@/shared/ui/BrandMark';
import type { SourceView } from './view';

/** 요금을 조회한 곳. 마크가 있는 회사는 마크와 이름, 없으면 같은 자리에 이름만 둔다 */
export function Source({ src }: { src: SourceView }) {
  if ('brand' in src) return <BrandSource name={src.brand} />;
  return (
    <span className="src">
      <span className="nm">{src.name}</span>
    </span>
  );
}
