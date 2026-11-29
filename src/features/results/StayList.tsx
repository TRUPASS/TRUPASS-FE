import { useId, useRef, useState } from 'react';
import { IconButton } from '@/shared/ui/Button';
import type { PickControl } from './pick';
import { StayCard } from './StayCard';
import type { FlightView, StayView } from './view';

/** 한 번에 보이는 숙소 수 (추천 숙소 3곳과 같은 너비) */
const PAGE = 3;

/** 넘겨 보는 묶음: 첫 묶음은 추천 숙소(stays), 그다음부터는 더 본 숙소(moreStays)를 순위대로 3곳씩 */
function pagesOf(f: FlightView): StayView[][] {
  const more = f.moreStays ?? [];
  const pages = [f.stays];
  for (let i = 0; i < more.length; i += PAGE) pages.push(more.slice(i, i + PAGE));
  return pages;
}

interface StayListProps {
  flight: FlightView;
  /** 이 항공권을 골랐는가 */
  on: boolean;
  ctl: PickControl;
}

/**
 * 펼친 자리의 숙소 카드. 더 본 숙소(moreStays)가 있으면 카드 아래 오른쪽의 [이전 · 다음 숙소]로 3곳씩 넘겨 본다
 * (옆으로 쓸어도 넘어간다). 더 본 숙소가 없으면 넘기기 없이 추천 숙소만 둔다(예전과 같은 마크업).
 */
export function StayList({ flight: f, on, ctl }: StayListProps) {
  const listId = useId();
  const touch = useRef<{ x: number; y: number } | null>(null);
  // 넘긴 묶음. 넘기기 전에는 고른 숙소가 있는 묶음(없으면 첫 묶음)을 보인다
  const [paged, setPaged] = useState<number | null>(null);
  // 이 항공권에서 고른 숙소가 바뀌면(넘겨 둔 채로 이 항공권을 고른 때 등) 넘긴 묶음을 잊고 고른 숙소가 있는 묶음을 보인다
  const picked = on ? ctl.stayId : '';
  const [seen, setSeen] = useState(picked);
  if (seen !== picked) {
    setSeen(picked);
    if (picked) setPaged(null);
  }
  const pages = pagesOf(f);
  const last = pages.length - 1;
  const holding = on ? pages.findIndex((p) => p.some((h) => h.id === ctl.stayId)) : -1;
  const page = Math.min(paged ?? Math.max(holding, 0), last);
  const shown = pages[page] ?? [];
  const go = (to: number) => {
    if (to >= 0 && to <= last) setPaged(to);
  };

  const cards = shown.map((h, k) => (
    <StayCard
      key={h.id}
      stay={h}
      index={k}
      flightId={f.id}
      checked={on && h.id === ctl.stayId}
      onPick={() => ctl.pickStay(f.id, h.id)}
    />
  ));
  if (!last) return <div className="stays">{cards}</div>;

  // "4–6 / 7": 지금 보이는 숙소의 순서와 전체 수 (한 곳뿐이면 "7 / 7")
  const first = pages.slice(0, page).reduce((n, p) => n + p.length, 1);
  const end = first + shown.length - 1;
  const total = pages.reduce((n, p) => n + p.length, 0);
  return (
    <>
      <div
        className="stays"
        id={listId}
        onTouchStart={(e) => {
          const t = e.touches[0];
          touch.current = t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const from = touch.current;
          const t = e.changedTouches[0];
          touch.current = null;
          if (!from || !t) return;
          const dx = t.clientX - from.x;
          // 옆으로 쓸었을 때만 넘긴다 (위아래로 쓸면 화면을 스크롤한다)
          if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(t.clientY - from.y)) {
            go(page + (dx < 0 ? 1 : -1));
          }
        }}
      >
        {cards}
        {/* 덜 찬 묶음도 카드 너비가 그대로이게 빈 자리를 채운다 */}
        {page > 0 &&
          Array.from({ length: PAGE - shown.length }, (_, k) => (
            <span key={k} className="stays-gap" aria-hidden="true" />
          ))}
      </div>
      <div className="stays-nav" role="group" aria-label="숙소 넘겨 보기">
        <span className="t-xs c3 num" aria-live="polite">
          {end > first ? `${first}–${end} / ${total}` : `${first} / ${total}`}
        </span>
        {/* 끝에서는 꺼진 모양만 보인다(disabled 로 막으면 키보드 초점이 사라지므로 aria-disabled 를 쓴다) */}
        <IconButton
          icon="chevron--left"
          size="sm"
          iconSize={16}
          label="이전 숙소"
          aria-controls={listId}
          aria-disabled={page === 0 ? true : undefined}
          onClick={() => go(page - 1)}
        />
        <IconButton
          icon="chevron--right"
          size="sm"
          iconSize={16}
          label="다음 숙소"
          aria-controls={listId}
          aria-disabled={page === last ? true : undefined}
          onClick={() => go(page + 1)}
        />
      </div>
    </>
  );
}
