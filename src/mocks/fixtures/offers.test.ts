// 목의 조합 금액 표가 맞게 적혔는지 확인한다. 화면 · 목은 금액을 계산하지 않고, 이 검사만 표의 숫자끼리 맞는지 본다.
import { comboRowOf, DEFAULT_SELECTION, offerFlightsOf, selectionError } from './offers';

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
