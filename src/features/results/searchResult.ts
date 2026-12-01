// 결과 화면(API)이 백엔드 응답을 화면 모양으로 옮긴다. 금액은 받은 값을 그대로 넘기고 더하거나 빼지 않는다.
import type { CondRow, RequestRowData } from '@/features/search/RequestPanel';
import type {
  Combination,
  OfferAddon,
  OfferFlight,
  SearchCondition,
  SearchVersion,
} from '@/shared/api/queries/searches';
import type { PromptKey } from '@/shared/lib/prompts';
import type { SummaryLine } from './SummaryPanel';
import { cabinText, listOf } from './view';

const CATEGORY: Record<SearchCondition['category'], PromptKey> = {
  FLIGHT: 'flight',
  STAY: 'stay',
  EXPERIENCE: 'exp',
};

const condRow = (c: SearchCondition): CondRow => ({
  key: String(c.conditionId),
  name: c.label,
  value: c.value,
  mark: c.note ?? (c.changed ? '변경' : undefined),
  changed: c.changed,
});

/** 요청 표: 문장 세 개와, category 로 나눠 sortOrder 순서로 늘어놓은 조건 */
export function requestRows(v: SearchVersion): Record<PromptKey, RequestRowData> {
  const rows: Record<PromptKey, RequestRowData> = {
    flight: { sentence: v.flightSentence, conds: [] },
    stay: { sentence: v.staySentence, conds: [] },
    exp: { sentence: v.experienceSentence, conds: [] },
  };
  [...v.conditions]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .forEach((c) => {
      const key = CATEGORY[c.category] as PromptKey | undefined;
      if (key) rows[key].conds.push(condRow(c));
    });
  return rows;
}

/** [선택한 조합]의 추가 선택 줄 이름 */
const ADDON_LINE: Record<OfferAddon['kind'], string> = {
  BAGGAGE: '수하물',
  BREAKFAST: '조식',
  OTHER: '추가',
};

/** 합계 옆에 적는 인원. 성인 수를 알면 "성인 2명", 모르면 탑승 인원 "2명" */
export function paxText(c: Combination, adults?: number | null): string {
  return adults != null ? `성인 ${adults}명` : `${c.flight.passengerCount}명`;
}

/**
 * [선택한 조합]: 줄마다 서버가 준 금액, 합계는 totalAmount, 예산 대비는 budgetGap 을 그대로 쓴다.
 * 줄 순서는 예시 화면과 같다: 항공권 · (수하물) · 숙소 · (조식). 추가 선택의 설명(성인 2명 왕복)은 결과 목록에서 찾는다.
 */
export function summaryOf(
  c: Combination,
  adults?: number | null,
  flights?: readonly OfferFlight[],
) {
  const pax = paxText(c, adults);
  const { airlineName, outboundFlightNo, inboundFlightNo, cabinClass } = c.flight;
  const flight = flights?.find((f) => f.flightOfferId === c.flight.flightOfferId);
  // 고른 숙소는 추천 숙소(stays)나 더 본 숙소(moreStays) 가운데 하나다
  const stay = [...(flight?.stays ?? []), ...listOf(flight?.moreStays)].find(
    (h) => h.stayOfferId === c.stay.stayOfferId,
  );
  const line = (a: Combination['addons'][number], offer?: OfferAddon): SummaryLine => ({
    k: ADDON_LINE[a.kind ?? offer?.kind ?? 'OTHER'],
    t: a.name,
    s: offer?.detail ?? '',
    p: a.amount,
  });
  const atFlight: SummaryLine[] = [];
  const atStay: SummaryLine[] = [];
  for (const a of c.addons) {
    const onFlight = flight?.addons.find((x) => x.addonId === a.addonId);
    if (onFlight) atFlight.push(line(a, onFlight));
    else
      atStay.push(
        line(
          a,
          stay?.addons.find((x) => x.addonId === a.addonId),
        ),
      );
  }
  // 고른 추가 선택 목록 없이 금액만 오면 한 줄로 둔다
  if (!c.addons.length && c.addonAmount > 0) {
    atStay.push({ k: '추가', t: '추가 선택', s: '', p: c.addonAmount });
  }
  const lines: SummaryLine[] = [
    {
      k: '항공권',
      // 오는 편이 없으면(null) 편도다
      t: inboundFlightNo
        ? `${airlineName} ${outboundFlightNo} / ${inboundFlightNo}`
        : `${airlineName} ${outboundFlightNo}`,
      s: `${cabinText(cabinClass)}, ${pax} ${inboundFlightNo ? '왕복' : '편도'}`,
      p: c.flightAmount,
    },
    ...atFlight,
    {
      k: '숙소',
      t: c.stay.hotelName,
      // 객실 이름이 없으면(null) 그 자리를 빼고 잇는다
      s: [
        c.stay.roomType,
        `${c.stay.nights}박`,
        c.stay.breakfastIncluded ? '조식 포함' : '조식 불포함',
      ]
        .filter(Boolean)
        .join(', '),
      p: c.stayAmount,
    },
    ...atStay,
  ];
  return { pax, sum: { lines, total: c.totalAmount, left: c.budgetGap ?? null } };
}
