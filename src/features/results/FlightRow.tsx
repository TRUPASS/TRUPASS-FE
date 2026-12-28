import type { CSSProperties } from 'react';
import { cx } from '@/shared/lib/cx';
import { formatKrw } from '@/shared/lib/format';
import { AirlineLogo } from '@/shared/ui/BrandMark';
import { Icon } from '@/shared/ui/Icon';
import { Tag } from '@/shared/ui/Status';
import { AddOn } from './AddOn';
import { LegTimes } from './LegTimes';
import type { PickControl } from './pick';
import { Source } from './Source';
import { StayList } from './StayList';
import type { FlightView } from './view';

interface FlightRowProps {
  flight: FlightView;
  /** 떠오르는 순서 */
  index: number;
  ctl: PickControl;
}

/**
 * 항공권 한 줄: 고르기 + 항공사(로고 · 이름) + 가는 편 · 오는 편 + 요금, 그 아래 요청과 맞는 점과 숙소 펼치기.
 * 펼친 자리에서 숙소와 추가 선택(수하물 · 조식)을 고른다.
 */
export function FlightRow({ flight: f, index, ctl }: FlightRowProps) {
  const on = f.id === ctl.flightId;
  // 고른 숙소는 추천 숙소나 더 본 숙소(moreStays) 가운데 하나다
  const picked = on
    ? [...f.stays, ...(f.moreStays ?? [])].find((h) => h.id === ctl.stayId)
    : undefined;
  // 취향 반영 조합의 숙소는 이 항공권의 숙소 목록에 없을 수 있다
  const pickedName = picked?.name ?? (on ? ctl.stayName : undefined);
  // 수하물은 항공권에, 조식은 고른 숙소(조식이 빠진 곳)에 붙는다
  const addOns = [...f.addOns, ...(picked?.addOns ?? [])];
  const pick = () => ctl.pickFlight(f.id);

  return (
    <article className={cx('fo rise', on && 'on')} style={{ '--i': index } as CSSProperties}>
      <div
        className="fo-r"
        // 줄의 빈 자리를 눌러도 그 항공권을 고른다 (라디오 이름표를 누른 경우는 라디오가 처리한다)
        onClick={(e) => {
          if (!(e.target instanceof Element && e.target.closest('label'))) pick();
        }}
      >
        <label className="fo-k">
          <input
            className="vh"
            type="radio"
            name="flight"
            value={f.id}
            checked={on}
            onChange={pick}
            // 이미 고른 항공권을 다시 눌러도 숙소를 펼친다
            onClick={pick}
          />
          <span className="rad" />
          <span className="vh">{`${f.air} ${f.out.no} 선택`}</span>
        </label>
        <div className="fo-a">
          {f.logo && <AirlineLogo name={f.logo} />}
          <div className="row g8">
            <span className="t-h3">{f.air}</span>
            {f.tags.map((t) => (
              <Tag key={t} tone="b">
                {t}
              </Tag>
            ))}
          </div>
          <span className="t-xs c3">{f.cls}</span>
        </div>
        <div className="fo-l">
          <LegTimes title="가는 편" leg={f.out} />
          {f.back && <LegTimes title="오는 편" leg={f.back} />}
        </div>
        <div className="fo-p">
          <span className="t-h2 num">{formatKrw(f.price)}</span>
          <Source src={f.src} />
        </div>
      </div>
      <details
        className="fo-s"
        open={ctl.open.includes(f.id)}
        onToggle={(e) => ctl.setOpen(f.id, e.currentTarget.open)}
      >
        <summary className="fo-tg">
          {f.fit && (
            <span className="fo-fit">
              <Icon name="checkmark" size={14} className="cok" />
              <span className="t-sm c2">{f.fit}</span>
            </span>
          )}
          <span className="fo-st">
            <Icon name="hotel" size={16} className="c3" />
            <span className="t-sm w5">
              {pickedName
                ? `고른 숙소 ${pickedName}`
                : `추천 숙소 ${f.stays.length}곳${f.from != null ? `, ${formatKrw(f.from)}부터` : ''}`}
            </span>
            {f.changed && <Tag tone="y fo-ch">변경</Tag>}
            <span className="fo-tb">
              <span className="tg-c">보기</span>
              <span className="tg-o">접기</span>
              <Icon name="chevron--down" size={16} />
            </span>
          </span>
        </summary>
        <div className="fo-w">
          <p className="t-xs c3 num">{f.basis}</p>
          <StayList flight={f} on={on} ctl={ctl} />
          {addOns.length > 0 && (
            <div className="ax" role="group" aria-label="추가 선택">
              <span className="ax-l t-xs c3">추가 선택</span>
              <div className="g6 grow">
                {addOns.map((a) => (
                  <AddOn
                    key={a.id}
                    item={a}
                    checked={on && ctl.addOns.includes(a.id)}
                    disabled={!on}
                    onChange={(v) => ctl.setAddOn(f.id, a.id, v)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      </details>
    </article>
  );
}
