import type { LegView } from './view';

/** 한 구간: 날짜와 편명, 그 아래 출발 시각 ─ 소요 시간 ─ 도착 시각 */
export function LegTimes({ title, leg }: { title: string; leg: LegView }) {
  return (
    <div className="lg2">
      <span className="lg2-k">
        <span className="tm-only c3">{title}</span>
        <span className="num">{leg.date}</span>
        <span className="c3">{leg.no}</span>
      </span>
      <div className="lg2-t">
        <div className="e">
          <b className="num">{leg.dep}</b>
          <span>{leg.depCode}</span>
        </div>
        <div className="m">
          <i />
          <span className="t-xs c3 nw">{leg.dur}</span>
          <i />
        </div>
        <div className="e">
          <b className="num">{leg.arr}</b>
          <span>{leg.arrCode}</span>
        </div>
      </div>
    </div>
  );
}
