import { FlightRow } from './FlightRow';
import type { PickControl } from './pick';
import type { FlightView } from './view';

interface OptionTableProps {
  /** 요청에 가까운 순서의 항공권 줄 */
  flights: FlightView[];
  /** 제목 옆에 적는 여정과 인원: "왕복, 성인 2명" */
  meta: string;
  /** 요금을 조회한 시각: "2026.11.10 14:02" */
  at?: string;
  /** 요금 칸의 이름: "왕복 요금" */
  fare: string;
  ctl: PickControl;
}

/**
 * 항공권 표. 항공권 한 건이 한 줄이고, 화면에 들어오면 한 줄씩 떠오른다.
 * 줄 아래의 [추천 숙소 3곳]을 펼쳐 숙소를 고른다.
 */
export function OptionTable({ flights, meta, at, fare, ctl }: OptionTableProps) {
  return (
    <section className="ocs">
      <div className="ocs-h">
        <div className="row g10 wrap">
          <h2 className="t-h3">{`항공권 ${flights.length}건`}</h2>
          <span className="t-sm c3">{meta}</span>
        </div>
        <span className="t-xs c3 fn">
          요청에 가까운 순{at && <span className="dt-only num">{`, 요금 조회 ${at}`}</span>}
        </span>
      </div>
      <div className="fo-hd d-only" aria-hidden="true">
        <span className="fo-k" />
        <span className="fo-a">항공사</span>
        <span className="fo-l">
          <span className="lg2">가는 편</span>
          <span className="lg2">오는 편</span>
        </span>
        <span className="fo-p">{fare}</span>
      </div>
      <div className="fos" role="radiogroup" aria-label="항공권 고르기">
        {flights.map((f, i) => (
          <FlightRow key={f.id} flight={f} index={i} ctl={ctl} />
        ))}
      </div>
    </section>
  );
}
