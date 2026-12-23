import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { CtaBar } from '@/features/results/CtaBar';
import { summaryOf } from '@/features/results/searchResult';
import { SummaryPanel } from '@/features/results/SummaryPanel';
import { moreOfferFlights } from '@/features/results/view';
import { apiErrorText, clockText } from '@/features/search/progressText';
import { searchPaths } from '@/features/search/searchRef';
import { ApiError } from '@/shared/api/client';
import { session, useSession } from '@/shared/auth/session';
import { usePlaceMapInfo } from '@/shared/api/queries/placeMapInfo';
import {
  PLACE_MAKING,
  usePlaces,
  useRecommendPlaces,
  type PlaceRecommendation,
} from '@/shared/api/queries/places';
import {
  useCombination,
  useSearchOffers,
  useSearchProgress,
  useSearchVersion,
  type SearchKey,
} from '@/shared/api/queries/searches';
import { useBodyClass } from '@/shared/hooks/useBodyClass';
import { mapsEnv } from '@/shared/lib/env';
import { Button } from '@/shared/ui/Button';
import { Bottom, Dock } from '@/shared/ui/Dock';
import { PageHead } from '@/shared/ui/PageHead';
import { Note, Spinner } from '@/shared/ui/Status';
import { ActsPanel } from './ActsPanel';
import { MapPanel, type MapLive } from './MapPanel';
import { PlacesPanel, PlacesPanelState } from './PlacesPanel';
import { actsViewOf, placeErrorText, placesViewOf, sourcesViewOf } from './placeView';
import { SourcesPanel } from './SourcesPanel';

const CTA = '이 조합으로 결제';
const FOOT =
  '결제 단계에서 결제 권한의 한도와 허용 항목을 확인합니다. 요금은 결제 직전에 한 번 더 조회합니다.';
const DOCK = {
  placeholder: '예) 건축물 탐방 장소를 더 넣어 주세요',
  hint: '장소와 활동을 바뀐 조건으로 다시 검색합니다. 항공권과 숙소 선택은 그대로 둡니다.',
  examples: ['건축물 탐방 장소를 더', '저녁 식당은 조용한 곳으로', '비 오는 날 갈 곳'],
};

/** 다시 시도해도 결과가 같은 오류 (지원하지 않는 도시 · 데이터 없음 · 숙소 좌표 없음 · 하루 한도) */
const FINAL_CODES = ['PLACE422_1', 'PLACE404_1', 'PLACE422_2', 'PLACE429_1'];
const retryable = (error: unknown) =>
  !(error instanceof ApiError && error.code && FINAL_CODES.includes(error.code));
/** 같은 추천을 이미 만드는 중이라는 응답(PLACE409_1)인가 */
const making = (error: unknown) => error instanceof ApiError && error.code === PLACE_MAKING;
/** 만드는 중이면 POST 를 다시 보내지 않고 이 간격으로 GET 을 다시 불러 결과를 확인한다 (최대 횟수까지) */
const MAKING_CHECK_MS = 5000;
const MAKING_CHECKS = 6;
/** 서버가 수정 요청을 저장하는 모양 (앞뒤 공백을 빼고 공백을 한 칸으로) */
const sentenceOf = (text: string) => text.trim().split(/\s+/).join(' ');
const STALE_BUSY = '숙소가 바뀌어 새 숙소 기준으로 장소를 다시 찾고 있습니다. 10~30초쯤 걸립니다.';

/** 경고 안내. 다시 찾을 수 있으면 버튼을 붙인다 */
function Warn({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div role="alert">
      <Note tone="y" icon="warning--alt">
        <div className="g4">
          <span>{text}</span>
          {onRetry && (
            <div className="row">
              <Button kind="txt" size="sm" after="renew" onClick={onRetry}>
                다시 찾기
              </Button>
            </div>
          )}
        </div>
      </Note>
    </div>
  );
}

/** 진행 안내 (스크린리더가 읽는다). 문장 왼쪽에 진행 중 표시를 둔다 */
function Busy({ text }: { text: string }) {
  return (
    <div role="status">
      <Note tone="b" icon="renew">
        <div className="busy">
          <Spinner />
          <span>{text}</span>
        </div>
      </Note>
    </div>
  );
}

/** 지도에 그릴 추천 장소와 범례 (숙소가 바뀌기 전의 추천이면 숙소만 그린다) */
function mapPlacesOf(r: PlaceRecommendation | undefined): Pick<MapLive, 'places' | 'legend'> {
  if (!r?.hotel.current) return { places: [], legend: [] };
  return {
    places: r.groups.flatMap((g) =>
      g.places.map((p) => ({ no: p.no, name: p.name, lat: p.latitude, lng: p.longitude })),
    ),
    legend: r.groups.flatMap((g) => {
      const first = g.places[0];
      const last = g.places.at(-1);
      if (!first || !last) return [];
      const range = first.no === last.no ? `${first.no}` : `${first.no}~${last.no}`;
      return [{ key: g.key, title: g.title, range }];
    }),
  };
}

/**
 * 숙소 위치와 추천 장소 (API). 시안 화면과 같은 모양을 서버 값으로 그린다.
 * - 지도: 고른 숙소(GET …/combination)의 좌표에 숙소와 추천 장소를 같은 번호로 표시한다 (Google 지도)
 * - 추천 장소 · 활동 · 검색 출처: 가장 최근 추천(GET …/places). 아직 없거나 숙소가 바뀐 뒤의 추천이면 한 번만 새로 만든다(POST, 10~30초)
 *   숙소가 바뀐 뒤의 추천은 그리지 않고 같은 자리에 다시 찾는 중이라고 알린다
 * - 평점과 실제 도보 시간(Google Maps, GET …/places/map-info): 추천을 띄운 뒤 한 번. 저장하지 않고 화면을 벗어나면 버린다
 * - 같은 추천을 만드는 중(PLACE409_1)이면 POST 를 다시 보내지 않고 GET 으로 결과를 확인한다
 * - 수정 요청 독: 적은 문장을 더해 장소만 다시 찾는다. 항공권과 숙소 선택은 그대로 둔다
 * - [선택한 조합] · 아래 합계 바: 결과 화면과 같은 값. 다음 단계는 결제 권한 화면이다
 */
export function SearchPlacesScreen({ searchKey }: { searchKey: SearchKey }) {
  const { searchId, versionNo } = searchKey;
  useBodyClass('has-dock');
  const version = useSearchVersion(searchId, versionNo);
  const combination = useCombination(searchId, versionNo);
  const c = combination.data;
  const offers = useSearchOffers(searchId, versionNo, { enabled: !!c });
  const places = usePlaces(searchKey);
  const recommend = useRecommendPlaces(searchKey);

  // 추천이 없거나(null) 숙소가 바뀐 뒤의 추천이면 새로 만든다. 같은 사유로는 한 번만 보낸다 (실패해도 다시 보내지 않는다)
  // 화면을 다시 열면 캐시 값이 아니라 이번에 다시 받은 GET 으로 정한다 (앞서 보낸 요청이 그사이 끝났을 수 있다)
  const data = places.data;
  const need =
    places.isSuccess && places.isFetchedAfterMount
      ? data === null
        ? 'none'
        : data && !data.hotel.current
          ? `stale.${data.recommendationNo}`
          : null
      : null;
  const fired = useRef<string | null>(null);
  // 요청 차례. 자동 생성 · Dock 제출 · 수동 재시도를 시작할 때, 계정이 바뀔 때, 화면을 떠날 때 올린다
  // 수동 재시도는 GET 확인을 기다리는 사이 차례가 바뀌었으면 오류를 지우지도, 다시 보내지도 않는다
  const turn = useRef(0);
  useEffect(
    () => () => {
      turn.current += 1;
    },
    [],
  );
  const { mutate, isPending, reset } = recommend;
  // 로그아웃했거나 다른 사람으로 바뀌면 앞 사람의 실패 · 수정 요청 문장과 다시 찾기를 지운다 (진행 중인 재시도 확인도 멈춘다)
  // 자동 생성도 새로 연 화면처럼 다시 한 번 할 수 있게 한다. 받아 둔 값은 clearOnSignOut 이 비워, 새 계정의 GET 을 받은 뒤에 정한다
  const userId = useSession()?.user.userId;
  const owner = useRef(userId);
  useEffect(() => {
    if (owner.current === userId) return;
    owner.current = userId;
    turn.current += 1;
    fired.current = null;
    reset();
  }, [userId, reset]);
  useEffect(() => {
    if (!need || isPending || fired.current === need) return;
    fired.current = need;
    turn.current += 1;
    mutate(undefined);
  }, [need, isPending, mutate]);

  // 만드는 중(PLACE409_1): 잠시 뒤 GET 을 다시 불러, 보낼 때 받아 둔 것과 다른 지금 숙소 기준 추천이 생겼으면 오류를 지운다
  // 수정 요청을 보냈으면 그 문장까지 적용된 추천이어야 끝난 것으로 본다. 아니면 요청이 빠진 채 오류만 사라진다
  const { refetch } = places;
  const before = recommend.context?.before;
  const asked = recommend.variables?.revisionRequest;
  const inMaking = making(recommend.error);
  const madeSince = useCallback(async () => {
    const { data: now } = await refetch();
    if (!now?.hotel.current || now.recommendationNo === before) return false;
    return !asked?.trim() || now.revisions.includes(sentenceOf(asked));
  }, [refetch, before, asked]);
  useEffect(() => {
    if (!inMaking) return;
    // 확인 중에 새 요청을 보냈거나 화면을 떠났으면 늦게 온 결과로 오류를 지우지 않는다
    let cancelled = false;
    let checks = 0;
    const timer = setInterval(() => {
      checks += 1;
      if (checks >= MAKING_CHECKS) clearInterval(timer);
      void madeSince().then((made) => {
        if (made && !cancelled) reset();
      });
    }, MAKING_CHECK_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [inMaking, madeSince, reset]);

  const v = version.data;
  const o = offers.data;
  // 목록 · 활동 · 출처는 지금 고른 숙소 기준의 추천만 그린다
  const rec = data?.hotel.current ? data : undefined;
  const stale = !!data && !data.hotel.current;
  // 평점과 실제 도보 시간: 추천을 띄운 뒤 한 번만 부른다(유료). Google 지도와만 함께 보여 줄 수 있어 지도 키가 없으면 부르지 않는다
  // 캐시에 남은 옛 추천으로 부르지 않게, 이번에 연 뒤에 받은 추천일 때만 부른다(다시 읽지 못했으면 부르지 않는다). 없거나 실패하면 추천 응답의 어림값 그대로다
  const mapInfo = usePlaceMapInfo(searchKey, userId, rec?.recommendationNo, {
    enabled: !!mapsEnv().apiKey && places.isFetchedAfterMount && places.isSuccess,
  });
  const view = useMemo(() => (rec ? placesViewOf(rec, mapInfo) : undefined), [rec, mapInfo]);
  const acts = useMemo(() => (rec ? actsViewOf(rec, mapInfo) : undefined), [rec, mapInfo]);
  const sources = useMemo(() => (rec ? sourcesViewOf(rec) : undefined), [rec]);
  const picked = c
    ? summaryOf(
        c,
        v?.adultCount ?? o?.adultCount,
        o ? [...o.flights, ...moreOfferFlights(o)] : undefined,
      )
    : undefined;
  const time = clockText(o?.priceCheckedAt ?? v?.priceCheckedAt ?? v?.completedAt ?? c?.selectedAt);
  const ver = time ? `v${versionNo} ${time}` : `v${versionNo}`;
  const revising = !!recommend.variables?.revisionRequest;
  // 마지막으로 보낸 요청 그대로 다시 보낸다 (수정 요청 문장도 그대로). 만드는 중이었으면 먼저 GET 으로 끝났는지 본다
  // 확인하는 사이 새 요청을 보냈거나 다시 찾기를 또 눌렀거나 화면을 떠났으면 이 재시도는 아무것도 하지 않는다
  // 로그아웃했거나 다른 사람으로 바뀌었을 때도 마찬가지다 (앞 사람의 요청을 다음 사람 이름으로 보내지 않는다)
  const retry = () => {
    const mine = ++turn.current;
    const who = session.get()?.user.userId;
    void (async () => {
      const made = inMaking && (await madeSince());
      if (turn.current !== mine || session.get()?.user.userId !== who) return;
      if (made) reset();
      else recommend.mutate(recommend.variables);
    })();
  };

  // 지도: 고른 숙소의 좌표가 먼저. 조합에 좌표가 없으면 추천에 적힌 숙소 좌표(없으면 null), 조합이 없으면 지금 숙소 기준 추천(hotel.current)에 적힌 숙소. 숙소가 바뀐 뒤의 추천으로는 그리지 않는다
  const same = rec?.hotel;
  const hotel: MapLive['hotel'] | undefined = c
    ? {
        name: c.stay.hotelName,
        address: c.stay.address ?? same?.address ?? null,
        lat: c.stay.latitude ?? same?.latitude ?? null,
        lng: c.stay.longitude ?? same?.longitude ?? null,
      }
    : rec
      ? {
          name: rec.hotel.name,
          address: rec.hotel.address,
          lat: rec.hotel.latitude,
          lng: rec.hotel.longitude,
        }
      : undefined;
  // 좌표가 없는 숙소는 이름과 도시로 지도에서 찾는다. 도시는 진행 상태에만 있다
  const noCoords = !!hotel && (hotel.lat == null || hotel.lng == null);
  const progress = useSearchProgress(searchId, versionNo, { enabled: noCoords });
  // 도시: 아직 불러오는 중이면 undefined, 불러왔는데 없거나 실패하면 null
  const city = progress.isSuccess
    ? (progress.data.destinationCity ?? null)
    : progress.isError
      ? null
      : undefined;
  const map = hotel ? <MapPanel live={{ hotel, city, ...mapPlacesOf(rec) }} /> : null;

  // 추천 장소 · 활동
  let lists: ReactNode;
  if (stale) {
    // 숙소를 바꾸기 전의 추천: 목록은 그리지 않고 같은 자리에 안내만 둔다
    lists = (
      <PlacesPanelState busy={!recommend.isError}>
        {recommend.isError ? (
          <Warn
            text={`숙소가 바뀌어 새 숙소 기준으로 다시 찾아야 합니다. ${placeErrorText(recommend.error)}`}
            onRetry={retryable(recommend.error) ? retry : undefined}
          />
        ) : (
          <Busy text={STALE_BUSY} />
        )}
      </PlacesPanelState>
    );
  } else if (rec && view && acts) {
    const notice: ReactNode = recommend.isPending ? (
      <Busy text="바뀐 조건으로 장소를 다시 찾고 있습니다. 10~30초쯤 걸립니다." />
    ) : null;
    lists = (
      <>
        <PlacesPanel data={view} notice={notice} />
        <ActsPanel acts={acts} walkNotice={mapInfo?.walkNotice} />
      </>
    );
  } else if (places.isPending) {
    lists = (
      <PlacesPanelState busy>
        <span className="t-sm c3" role="status">
          추천 장소를 불러오고 있습니다.
        </span>
      </PlacesPanelState>
    );
  } else if (places.isError) {
    lists = (
      <PlacesPanelState>
        <Warn text={placeErrorText(places.error)} />
      </PlacesPanelState>
    );
  } else if (recommend.isError) {
    lists = (
      <PlacesPanelState>
        <Warn
          text={placeErrorText(recommend.error, '추천 장소를 찾지 못했습니다.')}
          onRetry={retryable(recommend.error) ? retry : undefined}
        />
      </PlacesPanelState>
    );
  } else {
    lists = (
      <PlacesPanelState busy>
        <div className="busy t-sm c3" role="status">
          <Spinner />
          <span>추천 장소를 찾고 있습니다. 10~30초쯤 걸립니다.</span>
        </div>
      </PlacesPanelState>
    );
  }

  // 오른쪽: 선택한 조합 · 검색 출처
  let aside: ReactNode;
  if (c && picked) {
    aside = (
      <SummaryPanel
        sum={picked.sum}
        budget={c.budgetAmount ?? null}
        pax={picked.pax}
        ver={ver}
        cta={CTA}
        to={searchPaths.mandate(searchKey)}
        back="항공권과 숙소 다시 선택"
        backTo={searchPaths.results(searchKey)}
        foot={FOOT}
      />
    );
  } else if (combination.isError) {
    aside = (
      <div role="alert">
        <Note tone="y" icon="warning--alt">
          <div className="g4">
            <span>{apiErrorText(combination.error, '선택한 조합을 불러오지 못했습니다.')}</span>
            <Link className="lnk w5" to={searchPaths.results(searchKey)}>
              검색 결과로
            </Link>
          </div>
        </Note>
      </div>
    );
  } else {
    aside = (
      <section className="pnl" aria-busy="true">
        <div className="pnl-b">
          <span className="t-sm c3" role="status">
            선택한 조합을 불러오고 있습니다.
          </span>
        </div>
      </section>
    );
  }

  const dockHint =
    revising && recommend.isError
      ? placeErrorText(recommend.error, '장소를 다시 찾지 못했습니다. 잠시 뒤 다시 시도해 주세요.')
      : DOCK.hint;

  return (
    <>
      <title>숙소 위치와 추천 장소 | Trupass</title>
      <AppHeader on="새 검색" />
      <main className="main">
        <div className="cx g24">
          <PageHead
            head="숙소 주변을 살펴보세요"
            current={2}
            sub={
              hotel
                ? `고르신 숙소 ${hotel.name} 주변의 지도와 후기 검색 결과를 정리했습니다.`
                : undefined
            }
          />
          <div className="two">
            <div className="two-m">
              {map}
              {lists}
            </div>
            <aside className="two-r stick">
              {aside}
              {sources && <SourcesPanel data={sources} />}
            </aside>
          </div>
        </div>
      </main>
      <AppFooter />
      <Bottom
        dock={
          <Dock
            placeholder={DOCK.placeholder}
            hint={dockHint}
            examples={DOCK.examples}
            busy={recommend.isPending}
            onSubmit={(text) => {
              turn.current += 1;
              recommend.mutate({ revisionRequest: text });
            }}
          />
        }
        bar={
          c && picked ? (
            <CtaBar
              total={c.totalAmount}
              pax={picked.pax}
              label={CTA}
              to={searchPaths.mandate(searchKey)}
            />
          ) : undefined
        }
      />
    </>
  );
}
