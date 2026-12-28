import type { CSSProperties } from 'react';
import { cx } from '@/shared/lib/cx';
import { formatKrw } from '@/shared/lib/format';
import { AirlineLogo } from '@/shared/ui/BrandMark';
import { gapText } from './choice';
import { LegTimes } from './LegTimes';
import { Source } from './Source';
import type { ComboView } from './view';

interface ComboCardProps {
  combo: ComboView;
  /** 떠오르는 순서 */
  index: number;
  /** 한 묶음의 라디오 이름 */
  name: string;
  checked: boolean;
  onPick: () => void;
}

/**
 * 항공권 + 숙소 조합 한 장. 항공권 줄처럼 카드의 빈 자리를 눌러도 그 조합을 고른다.
 * 금액 · 시각은 글(title · reason)이 아니라 서버가 준 값으로 적는다.
 */
export function ComboCard({ combo: c, index, name, checked, onPick }: ComboCardProps) {
  // 이미 고른 조합은 카드의 어디를 눌러도 그대로 둔다 (뒤에 켠 추가 선택이 풀리지 않게)
  const pick = () => {
    if (!checked) onPick();
  };
  return (
    <article
      className={cx('cmb rise', checked && 'on')}
      style={{ '--i': index * 0.25 } as CSSProperties}
      // 라디오 이름표를 누른 경우는 라디오가 처리한다
      onClick={(e) => {
        if (!(e.target instanceof Element && e.target.closest('label'))) pick();
      }}
    >
      <label className="cmb-h">
        <input
          className="vh"
          type="radio"
          name={name}
          value={c.id}
          checked={checked}
          onChange={pick}
        />
        <span className="rad" />
        <span className="t-h3">{c.title}</span>
      </label>
      {c.reason && <p className="t-sm c2">{c.reason}</p>}
      <div className="cmb-f">
        <div className="cmb-a">
          {c.flight.logo && <AirlineLogo name={c.flight.logo} />}
          <span className="t-md w6">{c.flight.air}</span>
          <span className="t-xs c3">{c.flight.cls}</span>
        </div>
        <div className="fo-l">
          <LegTimes title="가는 편" leg={c.flight.out} />
          {c.flight.back && <LegTimes title="오는 편" leg={c.flight.back} />}
        </div>
        <div className="cmb-p">
          <span className="t-sm w5 num">{formatKrw(c.flight.price)}</span>
          <Source src={c.flight.src} />
        </div>
      </div>
      <div className="cmb-s">
        <img src={c.stay.photo} width={120} height={90} alt="" />
        <div className="cmb-b">
          <span className="t-md w6">{c.stay.name}</span>
          <span className="t-sm c2 num">{c.dates}</span>
          {c.stay.place && <span className="t-sm c2">{c.stay.place}</span>}
          <span className="t-sm c2">{c.stay.room}</span>
          {c.stay.cancel && <span className="t-xs c3">{c.stay.cancel}</span>}
        </div>
        <div className="cmb-p">
          <span className="t-sm w5 num">{formatKrw(c.stay.price)}</span>
          <Source src={c.stay.src} />
        </div>
      </div>
      <div className="cmb-t">
        <span className="t-sm c2">항공권 + 숙소 합계</span>
        <div className="cmb-g">
          {c.gap !== null && (
            <span className={cx('t-sm w5 num', c.gap >= 0 ? 'cok' : 'cbad')}>
              {`예산 대비 ${gapText(c.gap)}`}
            </span>
          )}
          <span className="t-h2 num">{formatKrw(c.total)}</span>
        </div>
      </div>
    </article>
  );
}
