import { useLayoutEffect, useRef } from 'react';
import type { SearchActivity } from '@/shared/api/queries/searches';

/**
 * 지금까지 한 일 (진행 상태의 activities). 오래된 것부터 서버 문장을 그대로 늘어놓고, 늘어나면 마지막 줄이 보이게 내린다.
 * 마지막 줄도 이미 끝난 일일 수 있어 진행 중 표시는 붙이지 않는다. 없으면(예전 응답 포함) 아무것도 그리지 않는다.
 */
export function ActivityLog({ items }: { items: readonly SearchActivity[] | null | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const count = items?.length ?? 0;
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count]);
  if (!items || !count) return null;
  return (
    // 줄이 많으면 안에서 넘겨 본다. 키보드로도 넘길 수 있게 초점을 받는다
    <div ref={box} className="srch-ac" role="log" aria-label="지금까지 한 일" tabIndex={0}>
      <ol>
        {items.map((a, i) => (
          <li key={`${i}.${a.at}`} className="t-sm">
            {a.text}
          </li>
        ))}
      </ol>
    </div>
  );
}
