// 목의 조합 금액 표가 맞게 적혔는지 확인한다. 화면 · 목은 금액을 계산하지 않고, 이 검사만 표의 숫자끼리 맞는지 본다.
import {
  aiPicksOf,
  comboRowOf,
  DEFAULT_SELECTION,
  moreFlightsOf,
  offerFlightsOf,
  selectionError,
} from './offers';

const BUDGET = { normal: 1600000, over: 800000 };

describe('목 결과 목록 · 조합 표', () => {
  it('판마다 항공권 3건 × 숙소 3곳의 모든 조합(추가 선택 포함)이 표에 있고, 표의 금액이 서로 맞는다', () => {
    for (const versionNo of [1, 2]) {
      for (const f of offerFlightsOf({ versionNo })) {
        expect(f.stays).toHaveLength(3);
        for (const h of f.stays) {
          const bag = f.addons.map((a) => a.addonId);
          const meal = h.addons.map((a) => a.addonId);
          // 조식은 조식이 빠진 숙소에만 있다
          const picks = meal.length ? [[], bag, meal, [...bag, ...meal]] : [[], bag];
          for (const addonIds of picks) {
            const row = comboRowOf(
              { versionNo },
              { flightOfferId: f.flightOfferId, stayOfferId: h.stayOfferId, addonIds },
            );
            expect(
              row,
              `${versionNo}/${f.flightOfferId}/${h.stayOfferId}/${addonIds}`,
            ).toBeDefined();
            const [, , , , flight, stay, addon, total, gapNormal, gapOver] = row!;
            expect(flight).toBe(f.priceAmount);
            expect(stay).toBe(h.priceAmount);
            expect(flight + stay + addon).toBe(total);
            expect(BUDGET.normal - total).toBe(gapNormal);
            expect(BUDGET.over - total).toBe(gapOver);
          }
        }
        // "부터" 금액은 그 항공권 숙소의 가장 낮은 요금
        expect(f.stayFromAmount).toBe(Math.min(...f.stays.map((h) => h.priceAmount)));
      }
    }
  });

  it('기본 조합은 1순위 항공권과 그 항공권의 1순위 숙소다', () => {
    const [first] = offerFlightsOf({ versionNo: 1 });
    expect(DEFAULT_SELECTION).toEqual({
      flightOfferId: first!.flightOfferId,
      stayOfferId: first!.stays[0]!.stayOfferId,
      addonIds: [],
    });
  });

  it('바꿀 수 없는 조합은 백엔드와 같은 오류 코드로 거절한다', () => {
    const v = { versionNo: 1 };
    expect(selectionError(v, { flightOfferId: 999, stayOfferId: 201, addonIds: [] })).toBe(
      'COMBINATION400_1',
    );
    // 다른 항공권의 숙소
    expect(selectionError(v, { flightOfferId: 101, stayOfferId: 211, addonIds: [] })).toBe(
      'COMBINATION400_2',
    );
    // 다른 항공권의 수하물 · 조식이 포함된 숙소의 조식
    expect(selectionError(v, { flightOfferId: 101, stayOfferId: 201, addonIds: [902] })).toBe(
      'COMBINATION400_3',
    );
    expect(selectionError(v, { flightOfferId: 101, stayOfferId: 202, addonIds: [951] })).toBe(
      'COMBINATION400_3',
    );
    expect(selectionError(v, { flightOfferId: 102, stayOfferId: 213, addonIds: [902, 963] })).toBe(
      null,
    );
  });
});

describe('목 결과 목록 · 더 본 항공권 · 숙소 (moreOffers)', () => {
  const more = (versionNo: number) => ({ versionNo, scenario: 'moreOffers' as const });

  it('판마다 더 본 항공권 · 숙소까지 모든 조합(추가 선택 포함)이 표에 있고, 표의 금액이 서로 맞는다', () => {
    for (const versionNo of [1, 2]) {
      const s = more(versionNo);
      for (const f of [...offerFlightsOf(s), ...moreFlightsOf(s)]) {
        expect(f.stays).toHaveLength(3);
        for (const h of [...f.stays, ...(f.moreStays ?? [])]) {
          const bag = f.addons.map((a) => a.addonId);
          const meal = h.addons.map((a) => a.addonId);
          // 수하물이 없는 항공권 · 조식이 포함된 숙소도 있어서 겹치는 묶음은 한 번만 본다
          const picks = [[], bag, meal, [...bag, ...meal]].filter(
            (ids, i, all) => all.findIndex((o) => String(o) === String(ids)) === i,
          );
          for (const addonIds of picks) {
            const pick = { flightOfferId: f.flightOfferId, stayOfferId: h.stayOfferId, addonIds };
            const row = comboRowOf(s, pick);
            expect(
              row,
              `${versionNo}/${f.flightOfferId}/${h.stayOfferId}/${addonIds}`,
            ).toBeDefined();
            expect(selectionError(s, pick)).toBeNull();
            const [, , , , flight, stay, addon, total, gapNormal, gapOver] = row!;
            expect(flight).toBe(f.priceAmount);
            expect(stay).toBe(h.priceAmount);
            expect(flight + stay + addon).toBe(total);
            expect(BUDGET.normal - total).toBe(gapNormal);
            expect(BUDGET.over - total).toBe(gapOver);
          }
        }
        // "부터" 금액은 추천 숙소 3곳 가운데 가장 낮은 요금 (더 본 숙소는 넣지 않는다)
        expect(f.stayFromAmount).toBe(Math.min(...f.stays.map((h) => h.priceAmount)));
      }
    }
  });

  it('더 본 항공권은 4순위부터, 더 본 숙소는 항공권마다 4순위부터 표식 없이 온다', () => {
    const s = more(1);
    const flights = offerFlightsOf(s);
    const extra = moreFlightsOf(s);
    expect(extra.map((f) => [f.flightOfferId, f.rank])).toEqual([
      [104, 4],
      [105, 5],
      [106, 6],
    ]);
    expect(extra.map((f) => f.tags)).toEqual([[], [], []]);
    // 더 본 숙소가 없는 항공권도 있다 (빈 목록)
    expect([...flights, ...extra].map((f) => f.moreStays?.length)).toEqual([4, 3, 0, 2, 0, 0]);
    for (const f of [...flights, ...extra]) {
      expect(f.moreStays?.map((h) => h.rank)).toEqual(f.moreStays?.map((_, i) => i + 4));
      expect(f.moreStays?.every((h) => h.tags.length === 0)).toBe(true);
    }
    // 수하물을 더 살 수 없는 항공권 (추가 선택은 조식만)
    expect(extra[1]!.addons).toEqual([]);
  });

  it('다른 시나리오에서는 더 본 항공권 · 숙소가 빈 목록이다', () => {
    for (const s of [{ versionNo: 1 }, { versionNo: 2, scenario: 'overBudget' as const }]) {
      expect(moreFlightsOf(s)).toEqual([]);
      expect(offerFlightsOf(s).map((f) => f.moreStays)).toEqual([[], [], []]);
    }
  });

  it('더 본 항공권 · 숙소는 moreOffers 에서만 고를 수 있고, 고를 수 없는 것은 같은 오류 코드로 거절한다', () => {
    const v = { versionNo: 1 };
    expect(selectionError(v, { flightOfferId: 101, stayOfferId: 206, addonIds: [] })).toBe(
      'COMBINATION400_2',
    );
    expect(selectionError(v, { flightOfferId: 104, stayOfferId: 231, addonIds: [] })).toBe(
      'COMBINATION400_1',
    );
    const m = more(1);
    expect(selectionError(m, { flightOfferId: 101, stayOfferId: 206, addonIds: [] })).toBeNull();
    expect(
      selectionError(m, { flightOfferId: 104, stayOfferId: 231, addonIds: [904, 981] }),
    ).toBeNull();
    expect(selectionError(m, { flightOfferId: 105, stayOfferId: 241, addonIds: [991] })).toBeNull();
    // 수하물이 없는 항공권의 수하물 · 다른 항공권의 더 본 숙소 · v2 에 없는 숙소
    expect(selectionError(m, { flightOfferId: 105, stayOfferId: 241, addonIds: [904] })).toBe(
      'COMBINATION400_3',
    );
    expect(selectionError(m, { flightOfferId: 102, stayOfferId: 206, addonIds: [] })).toBe(
      'COMBINATION400_2',
    );
    expect(selectionError(more(2), { flightOfferId: 104, stayOfferId: 232, addonIds: [] })).toBe(
      'COMBINATION400_2',
    );
  });
});

describe('목 취향 반영 조합', () => {
  const pick = { flightOfferId: 101, stayOfferId: 301, addonIds: [] };

  it('추천에만 있는 숙소는 그 추천을 준 검색에서만 고를 수 있다', () => {
    const known = { versionNo: 1, staySentence: '온천이 있는 숙소' };
    expect(selectionError(known, pick)).toBeNull();
    expect(selectionError({ ...known, scenario: 'aiFailed' }, pick)).toBe('COMBINATION400_2');
    expect(selectionError({ versionNo: 1, staySentence: ' ' }, pick)).toBe('COMBINATION400_2');
  });

  it('문장이 없어도 회원 정보에 관심사가 있으면 추천한다', () => {
    const s = {
      searchId: 1,
      versionNo: 1,
      userId: 1,
      flightSentence: '12월 18일 인천에서 도쿄',
      staySentence: '',
      experienceSentence: '',
      startedAt: 0,
    };
    expect(aiPicksOf(s, 'normal').status).toBe('NO_TASTE');
    expect(aiPicksOf({ ...s, hasInterests: true }, 'normal').status).toBe('READY');
  });
});
