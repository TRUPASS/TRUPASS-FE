import { useState } from 'react';
import { useSearchVersion, type SearchKey } from '@/shared/api/queries/searches';
import { useTravelers } from '@/shared/api/queries/travelers';
import type { Traveler } from '@/shared/api/travelers';

/** 처음 고른 상태: 본인이 있으면 본인 */
const firstPick = (travelers: Traveler[]) =>
  travelers.filter((t) => t.self).map((t) => t.travelerId);

/**
 * 결제 확인에서 고른 탑승객 · 투숙객. 검색 인원(성인 N명)만큼 고른다.
 * 고른 여행자는 화면의 상태로만 둔다(저장소에 남기지 않는다). 결제 금액 칸이 이 값으로 주문 초안을 만든다.
 * initial: 처음부터 골라 둘 여행자 (새로고침하고 이어받은 초안의 여행자). 없으면 본인
 */
export function usePickTravelers(searchKey: SearchKey, initial: number[] | null = null) {
  const version = useSearchVersion(searchKey.searchId, searchKey.versionNo);
  const query = useTravelers();
  const [chosen, setChosen] = useState(initial);
  /** 여행자를 고쳐 저장한 횟수. 가린 여권번호만으로는 번호가 바뀐 것을 알 수 없어 따로 센다 */
  const [edits, setEdits] = useState(0);

  const need = version.data?.adultCount ?? null;
  // 인원을 알 수 없다: 조회가 실패했거나, 받은 검색에 성인 수가 없다(문장 해석 전 등)
  const needUnknown =
    need === null && !version.isFetching && (version.isError || version.isSuccess);
  const travelers = query.data?.travelers ?? [];
  // 그사이 지워진 여행자는 빼고, 인원보다 많이 고른 것은 앞에서부터 인원만큼만 쓴다
  const ids = (chosen ?? firstPick(travelers))
    .filter((id) => travelers.some((t) => t.travelerId === id))
    .slice(0, need ?? undefined);
  const picked = ids
    .map((id) => travelers.find((t) => t.travelerId === id))
    .filter((t): t is Traveler => t !== undefined);
  const missing = need !== null ? need - ids.length : 0;
  const noPassport = picked.filter((t) => !t.passport).length;

  /** 이대로는 주문할 수 없는 이유. 없으면 null */
  const blocker = needUnknown
    ? '검색 인원을 확인할 수 없습니다.'
    : need === null
      ? '검색 인원을 확인하는 중입니다.'
      : !query.data
        ? query.isError
          ? '여행자 목록을 불러오지 못했습니다.'
          : '여행자를 불러오는 중입니다.'
        : missing > 0
          ? `탑승객 · 투숙객을 ${missing}명 더 골라 주세요.`
          : noPassport > 0
            ? '여권 정보가 없는 여행자가 있습니다. 여권 정보를 넣어 주세요.'
            : null;

  return {
    searchKey,
    version,
    query,
    need,
    needUnknown,
    ids,
    picked,
    missing,
    noPassport,
    blocker,
    /** 고른 여행자의 내용. 바뀌면 받아 둔 초안을 버린다 (고른 순서는 상관없다) */
    basis: JSON.stringify([
      edits,
      [...picked]
        .sort((a, b) => a.travelerId - b.travelerId)
        .map((t) => [
          t.travelerId,
          t.nameKo,
          t.familyName,
          t.givenName,
          t.birthDate,
          t.gender,
          t.nationality,
          t.passport?.numberMasked,
          t.passport?.expiresOn,
          t.passport?.issuingCountry,
        ]),
    ]),
    choose: setChosen,
    noteSaved: (travelerId: number) => {
      if (ids.includes(travelerId)) setEdits((n) => n + 1);
    },
  };
}

export type TravelerSelection = ReturnType<typeof usePickTravelers>;
