import type { ReactNode } from 'react';

interface TripFrameProps {
  title: string;
  /** 예약 상태 (Status). 공유받은 일정에는 없다 */
  badge?: ReactNode;
  /** "출발까지 38일", 공유받은 일정은 "3박" */
  when: string;
  /** 요약: 기간 · 인원 · 주문번호 등 */
  facts: readonly (readonly [name: string, value: string])[];
  children: ReactNode;
}

/** 여행 한 건의 큰 패널: 제목과 상태, 요약(기간 · 인원 · 주문번호) 아래에 일정을 둔다 */
export function TripFrame({ title, badge, when, facts, children }: TripFrameProps) {
  return (
    <section className="pnl clip">
      <div className="pnl-h jb">
        <div className="row g10 wrap">
          <h2 className="t-h3">{title}</h2>
          {badge}
        </div>
        <span className="t-sm c2 fn num">{when}</span>
      </div>
      <dl className="trip-m">
        {facts.map(([k, v]) => (
          <div key={k} className="g2">
            <dt className="t-xs c3">{k}</dt>
            <dd className="t-md w5 num">{v}</dd>
          </div>
        ))}
      </dl>
      {children}
    </section>
  );
}
