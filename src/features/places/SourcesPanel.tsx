import { useMemo } from 'react';
import { BrandMark } from '@/shared/ui/BrandMark';
import { brandName } from '@/shared/ui/brandName';
import { Kv } from '@/shared/ui/Status';
import { sampleSources, type SourcesView } from './placeView';

/** 오른쪽: 검색 출처. 지도 · 후기 · 활동을 어디서 몇 건 찾았는지 적는다. data 가 없으면 시안 자료 */
export function SourcesPanel({ data }: { data?: SourcesView }) {
  const view = useMemo(() => data ?? sampleSources(), [data]);
  return (
    <section className="pnl">
      <div className="pnl-h jb">
        <h2 className="t-h3">검색 출처</h2>
        {view.at && <span className="t-xs c3 num">{view.at}</span>}
      </div>
      <div className="pnl-b pnl-kv">
        <div>
          {view.rows.map((row, i) => (
            <Kv key={row.use} k={row.use} line={i > 0}>
              <div className="g4">
                {row.brands.map((b) => (
                  <span key={b} className="src">
                    <BrandMark name={b} size={14} />
                    <span className="nm">{brandName(b)}</span>
                  </span>
                ))}
                {row.names?.map((n) => (
                  <span key={n} className="src">
                    <span className="nm">{n}</span>
                  </span>
                ))}
                <span className="t-sm c2">{row.count}</span>
              </div>
            </Kv>
          ))}
        </div>
        {view.links && view.links.length > 0 && (
          <details className="src-ls">
            <summary className="t-sm lnk">{`출처 ${view.links.length}건 보기`}</summary>
            <ol className="g4">
              {view.links.map((l) => (
                <li key={l.no} className="t-xs c2">
                  <a className="lnk" href={l.href} target="_blank" rel="noopener noreferrer">
                    {l.title}
                  </a>
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </section>
  );
}
