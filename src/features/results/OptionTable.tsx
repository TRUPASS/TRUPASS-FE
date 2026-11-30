import { useId, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '@/shared/ui/Button';
import { FlightRow } from './FlightRow';
import type { PickControl } from './pick';
import type { FlightView } from './view';

interface OptionTableProps {
  /** 요청에 가까운 순서의 항공권 줄 */
  flights: FlightView[];
  /** 더 본 항공권 (표식 없음, 요청에 가까운 순). 있으면 표 아래 [항공권 N건 더보기]로 같은 표에 이어 붙인다 */
  more?: FlightView[];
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
 * 더 본 항공권이 있으면 표 아래 [항공권 N건 더보기]로 같은 모양의 줄을 이어 붙이고 [접기]로 다시 접는다 (없으면 버튼도 없다).
 */
export function OptionTable({ flights, more = [], meta, at, fare, ctl }: OptionTableProps) {
  const listId = useId();
  // 더 본 항공권을 펼쳤는가. 누르기 전(null)에는 접어 두되, 더 본 항공권을 고른 채로 열면(다시 불러온 경우 등) 펼쳐 둔다
  const [expanded, setExpanded] = useState<boolean | null>(null);
  if (expanded === null && more.some((f) => f.id === ctl.flightId)) setExpanded(true);
  const shown = more.length > 0 && expanded === true;
  const toggle = (e: MouseEvent<HTMLElement>) => {
    if (!shown) {
      setExpanded(true);
      return;
    }
    // 접으면 위의 줄이 빠지면서 버튼이 화면 위로 밀려날 수 있다. 접은 뒤 버튼이 보이게 둔다 (초점은 버튼에 그대로 있다)
    const button = e.currentTarget;
    flushSync(() => setExpanded(false));
    button.scrollIntoView?.({ block: 'nearest' });
  };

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
      <div
        className="fos"
        id={more.length > 0 ? listId : undefined}
        role="radiogroup"
        aria-label="항공권 고르기"
      >
        {flights.map((f, i) => (
          <FlightRow key={f.id} flight={f} index={i} ctl={ctl} />
        ))}
        {/* 더 본 항공권은 같은 줄 모양으로 잇는다. 여러 건이어도 오래 기다리지 않게 짧은 간격으로 떠오른다 */}
        {shown &&
          more.map((f, i) => <FlightRow key={f.id} flight={f} index={i * 0.25} ctl={ctl} />)}
      </div>
      {more.length > 0 && (
        <div className="fo-more">
          <Button
            size="sm"
            after={shown ? 'chevron--up' : 'chevron--down'}
            aria-expanded={shown}
            aria-controls={listId}
            onClick={toggle}
          >
            {shown ? '접기' : `항공권 ${more.length}건 더보기`}
          </Button>
        </div>
      )}
    </section>
  );
}
