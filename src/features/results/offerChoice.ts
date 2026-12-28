// 결과 화면(API)에서 고른 조합. 고를 때마다 조합 바꾸기(PUT …/combination)를 보내고, [선택한 조합] · 합계는 서버가 돌려준 값으로 바뀐다.
// 화면의 라디오 · 체크는 누르는 즉시 바뀌고, 서버가 거절하면 마지막으로 저장된 조합으로 되돌린다.
// 빠르게 여러 번 고르면 보내는 중에 고른 것은 모아 두었다가 마지막 것만 이어서 보낸다(서버에 남는 조합 = 마지막에 고른 것).
// 자동 결제가 기다리고 있으면 항공권 · 숙소를 바꾸기 전에 묻는다(before). 확인하기 전에는 화면의 선택도 바꾸지 않는다.
// 한 번 누른 것이 두 번 들어와도(항공권 라디오의 click · change) 마지막에 고른 것과 같은 조합은 다시 보내지 않는다.
import { useRef, useState } from 'react';
import {
  useChangeCombination,
  type Combination,
  type SearchKey,
} from '@/shared/api/queries/searches';
import type { PickControl } from './pick';
import type { ComboView, FlightView } from './view';

interface Selection {
  flightId: string;
  stayId: string;
  addOns: string[];
}

const fromCombination = (c: Combination): Selection => ({
  flightId: String(c.flight.flightOfferId),
  stayId: String(c.stay.stayOfferId),
  addOns: c.addons.map((a) => String(a.addonId)),
});

const sameSelection = (a: Selection, b: Selection) =>
  a.flightId === b.flightId &&
  a.stayId === b.stayId &&
  a.addOns.length === b.addOns.length &&
  a.addOns.every((id) => b.addOns.includes(id));

/** 항공권을 바꿀 때 이어서 고를 추가 선택: 전 항공권에서 고른 항공권 쪽 추가 선택과 같은 종류 (숙소 쪽 추가 선택은 풀린다) */
function carriedAddOns(from: FlightView | undefined, to: FlightView, picked: readonly string[]) {
  const kinds = new Set(
    (from?.addOns ?? []).filter((a) => picked.includes(a.id)).map((a) => a.kind),
  );
  return to.addOns.filter((a) => kinds.has(a.kind)).map((a) => a.id);
}

export function useOfferChoice(
  key: SearchKey,
  flights: readonly FlightView[] | undefined,
  combination: Combination | undefined,
  /** 자동 결제를 멈추게 되는 일을 하기 전에 묻고, 확인하면 run 을 부른다 */
  before: (run: () => Promise<void> | void) => void,
  /** 항공권 표 밖에서 고르는 조합 (취향 반영 · 날짜를 바꾼 대안). 숙소나 항공권이 결과 목록에 없을 수 있다 */
  combos: readonly ComboView[] = [],
) {
  const change = useChangeCombination(key);
  // 누른 뒤 서버 응답을 기다리는 동안의 선택. 없으면 서버에 저장된 조합을 그대로 보인다
  const [local, setLocal] = useState<Selection | null>(null);
  const [open, setOpenList] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const [touched, setTouched] = useState(false);
  const queued = useRef<Selection | null>(null);
  /** 보내는 중이면 모아 둔 것까지 다 보냈을 때 끝난다 */
  const sending = useRef<Promise<void> | null>(null);
  // 마지막에 고른 조합(보내는 중이거나 보낼 차례인 것). 라디오를 한 번 누르면 click · change 가 함께 와서
  // 같은 렌더의 current 로 두 번 고르게 되므로, current 가 아니라 이것과 견줘 같은 조합은 다시 보내지 않는다
  const chosen = useRef<Selection | null>(null);

  const server = combination ? fromCombination(combination) : null;
  const current = local ?? server;
  const flightOf = (id: string) => flights?.find((f) => f.id === id);
  /** 고른 숙소의 이름. 항공권의 숙소(stays · moreStays)에 없으면 조합 목록에서 찾는다 */
  const stayNameOf = ({ flightId, stayId }: Selection) => {
    const f = flightOf(flightId);
    return (
      [...(f?.stays ?? []), ...(f?.moreStays ?? [])].find((h) => h.id === stayId)?.name ??
      combos.find((o) => o.flightId === flightId && o.stayId === stayId)?.stay.name
    );
  };

  /** 모아 둔 것을 보낸다. 이미 보내는 중이면 거기에 맡기고 함께 기다린다 */
  function flush() {
    sending.current ??= send();
    return sending.current;
  }

  async function send() {
    setPending(true);
    let failed: unknown = null;
    while (queued.current) {
      const next = queued.current;
      queued.current = null;
      try {
        await change.mutateAsync({
          flightOfferId: Number(next.flightId),
          stayOfferId: Number(next.stayId),
          addonIds: next.addOns.map(Number),
        });
        failed = null;
      } catch (e) {
        failed = e;
      }
    }
    sending.current = null;
    chosen.current = null;
    setPending(false);
    // 다 보냈으면 서버 값을 따른다. 마지막 것이 거절됐으면 마지막으로 저장된 조합으로 되돌리고 이유를 보인다
    setError(failed);
    setLocal(null);
  }

  const save = (next: Selection) => {
    // 묻는 사이에 같은 조합이 됐을 수 있다
    if (chosen.current && sameSelection(chosen.current, next)) return sending.current ?? undefined;
    chosen.current = next;
    setLocal(next);
    setTouched(true);
    setError(null);
    queued.current = next;
    return flush();
  };

  const choose = (next: Selection) => {
    const last = chosen.current ?? current;
    if (!last || sameSelection(last, next)) return;
    // 추가 선택만 바꾸면 자동 결제는 멈추지 않는다 (백엔드 SearchCombinationService)
    if (last.flightId === next.flightId && last.stayId === next.stayId) void save(next);
    else before(() => save(next));
  };

  const openRow = (f: string) => setOpenList((list) => (list.includes(f) ? list : [...list, f]));

  const pick: PickControl = {
    flightId: current?.flightId ?? '',
    stayId: current?.stayId ?? '',
    stayName: current ? stayNameOf(current) : undefined,
    addOns: current?.addOns ?? [],
    open,
    setOpen: (f, on) =>
      setOpenList((list) =>
        list.includes(f) === on ? list : on ? [...list, f] : list.filter((x) => x !== f),
      ),
    /** 항공권을 고른다. 그 항공권의 숙소를 펼치고, 고른 숙소와 같은 숙소가 그 일정에 없으면 1순위 숙소로 바꾼다 */
    pickFlight: (f) => {
      openRow(f);
      if (!current || current.flightId === f) return;
      const to = flightOf(f);
      const from = flightOf(current.flightId);
      if (!to || !to.stays.length) return;
      // 같은 숙소는 더 본 숙소(moreStays)에서도 찾는다
      const name = stayNameOf(current);
      const stay =
        [...to.stays, ...(to.moreStays ?? [])].find((h) => h.name === name) ?? to.stays[0]!;
      choose({ flightId: f, stayId: stay.id, addOns: carriedAddOns(from, to, current.addOns) });
    },
    /** 숙소를 고른다. 그 숙소가 딸린 항공권도 함께 고르고, 숙소 쪽 추가 선택(조식)은 풀린다 */
    pickStay: (f, h) => {
      if (!current) return;
      const to = flightOf(f);
      if (!to) return;
      const from = flightOf(current.flightId);
      const addOns =
        current.flightId === f
          ? current.addOns.filter((id) => to.addOns.some((a) => a.id === id))
          : carriedAddOns(from, to, current.addOns);
      choose({ flightId: f, stayId: h, addOns });
    },
    /** 추가 선택을 켜거나 끈다. 고른 항공권의 것만 받는다 */
    setAddOn: (f, id, on) => {
      if (!current || current.flightId !== f) return;
      const addOns = on
        ? [...new Set([...current.addOns, id])]
        : current.addOns.filter((x) => x !== id);
      choose({ ...current, addOns });
    },
  };

  /** 항공권과 숙소가 정해진 조합을 한 번에 고른다. 추가 선택은 모두 풀린다 */
  const pickCombo = (o: ComboView) =>
    choose({ flightId: o.flightId, stayId: o.stayId, addOns: [] });

  return { pick, pickCombo, pending, error, touched };
}
