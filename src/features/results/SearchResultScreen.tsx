import { useEffect, useMemo, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { routes } from '@/app/routes';
import { ResultAutoPay } from '@/features/autoPay/ResultAutoPay';
import { useStopAsk } from '@/features/autoPay/StopAsk';
import { autoPayUnpaid } from '@/features/autoPay/result';
import { ResultPriceWatch } from '@/features/priceWatch/ResultPriceWatch';
import { withNotice } from '@/features/search/notice';
import {
  apiErrorText,
  clockText,
  failureText,
  SEARCH_CANCELED_TEXT,
  stampText,
  TEST_PRICE_NOTICE,
} from '@/features/search/progressText';
import { RequestPanel } from '@/features/search/RequestPanel';
import { searchPaths } from '@/features/search/searchRef';
import { ApiError } from '@/shared/api/client';
import { useSearchAutoPayment } from '@/shared/api/queries/autoPayments';
import {
  useCombination,
  useReviseSearch,
  useSearchHistory,
  useSearchOffers,
  useSearchProgress,
  useSearchVersion,
  type SearchKey,
} from '@/shared/api/queries/searches';
import { useSignedInUser } from '@/shared/auth/member';
import { useBodyClass } from '@/shared/hooks/useBodyClass';
import { formatKrw } from '@/shared/lib/format';
import { Bottom, Dock } from '@/shared/ui/Dock';
import { PageHead } from '@/shared/ui/PageHead';
import { Note } from '@/shared/ui/Status';
import { Tabs } from '@/shared/ui/Tabs';
import { AiPicksPanel } from './AiPicksPanel';
import { Alternatives } from './Alternatives';
import { gapText } from './choice';
import { CtaBar } from './CtaBar';
import { DOCK_TEXT } from './dockText';
import { HistoryPanel, type SearchVersion as HistoryRow } from './HistoryPanel';
import { useOfferChoice } from './offerChoice';
import { OptionTable } from './OptionTable';
import { requestRows, summaryOf } from './searchResult';
import { SummaryPanel } from './SummaryPanel';
import { TravelBadges } from './TravelBadges';
import {
  aiPickViews,
  alternativeViews,
  moreOfferFlights,
  moreOfferViews,
  offerViews,
} from './view';

const CTA = '추천 장소 보기';
const FOOT = '다음 화면에서 숙소 위치와 맞춤 추천 장소를 확인한 뒤 결제로 넘어갑니다.';

/** 불러오는 중이거나 불러오지 못한 칸 */
function Pending({ error, what }: { error?: unknown; what: string }) {
  if (error !== undefined) {
    return (
      <div role="alert">
        <Note tone="y" icon="warning--alt">
          <div className="g4">
            <span>{apiErrorText(error, `${what}을 불러오지 못했습니다.`)}</span>
            <Link className="lnk w5" to={routes.search}>
              새 검색으로
            </Link>
          </div>
        </Note>
      </div>
    );
  }
  return (
    <section className="pnl" aria-busy="true">
      <div className="pnl-b">
        <span className="t-sm c3" role="status">{`${what}을 불러오고 있습니다.`}</span>
      </div>
    </section>
  );
}

/** 조합 · 결과가 없을 때 새 검색으로 이끄는 안내 */
function Empty({ text }: { text: string }) {
  return (
    <div role="alert">
      <Note tone="y" icon="warning--alt">
        <div className="g4">
          <span>{text}</span>
          <Link className="lnk w5" to={routes.search}>
            새 검색으로
          </Link>
        </div>
      </Note>
    </div>
  );
}

/**
 * 검색 결과 (API). 배포본 결과 화면과 같은 모양을 서버 값으로 그린다.
 * - 요청 표: 검색 조건(GET …/versions/{n})
 * - 항공권 표: 결과 목록(GET …/offers). 항공권은 요청에 가까운 순(1~3순위), 줄을 펼치면 그 항공권의 숙소 1~3순위와 추가 선택
 * - 날짜를 바꾼 대안(offers 의 alternatives): 예산 안 조합이 없을 때만 항공권 표 아래에 서버 문구와 함께 둔다
 * - 취향 반영 탭: AI 가 고른 항공권 + 숙소 조합(offers 의 aiPicks). 받지 못했으면 탭 없이 항공권 표만 둔다.
 *   탭만 바꾸면 고른 조합은 그대로고, 조합을 고르면 항공권 표와 같은 방법으로 보낸다
 * - [선택한 조합] · 아래 합계 바: 조합(GET …/combination). 처음 값은 1순위 항공권 + 그 항공권의 1순위 숙소이고,
 *   고를 때마다 PUT …/combination 을 보내 서버가 다시 계산한 금액으로 바꾼다 (FE 는 더하거나 빼지 않는다)
 * - 수정 요청 독: 적은 문장으로 다시 검색(POST …/versions)하고 새 버전의 검색 중 화면으로 간다. 다시 찾은 결과(v2~)에는 검색 기록을 둔다
 * - 자동 결제를 켠 검색이면 제목 아래에 그 상태를 한 줄로 보여 준다 (ResultAutoPay). 기다리는 동안 다른 조합을 고르거나
 *   수정 요청을 보내면 서버가 자동 결제를 멈추므로 먼저 묻는다 (useStopAsk)
 * - [선택한 조합] 아래에는 조건부 자동 결제 칸을 둔다 (ResultPriceWatch)
 * 조합이 아직 없으면(COMBINATION404_1) 진행 상태를 보고, 진행 중이거나 답을 기다리면 검색 중 화면으로, 실패 · 취소면 새 검색으로 보낸다.
 */
export function SearchResultScreen({ searchKey }: { searchKey: SearchKey }) {
  const navigate = useNavigate();
  const { searchId, versionNo } = searchKey;
  useBodyClass('has-dock');
  const version = useSearchVersion(searchId, versionNo);
  const combination = useCombination(searchId, versionNo);
  const notReady =
    combination.error instanceof ApiError && combination.error.code === 'COMBINATION404_1';
  const progress = useSearchProgress(searchId, versionNo, { enabled: notReady });
  const offers = useSearchOffers(searchId, versionNo, { enabled: !notReady });
  const revised = versionNo > 1;
  const history = useSearchHistory(searchId, { enabled: revised });
  const revise = useReviseSearch(searchId);

  useEffect(() => {
    const p = progress.data;
    if (!notReady || !p) return;
    const key = { searchId, versionNo };
    // 답을 기다리는 검색(NEEDS_INPUT)의 질문도 검색 중 화면에 있다
    if (p.status === 'IN_PROGRESS' || p.status === 'NEEDS_INPUT') {
      void navigate(searchPaths.progress(key), { replace: true });
    } else if (p.status === 'FAILED') {
      void navigate(routes.search, {
        replace: true,
        state: withNotice({ tone: 'fail', text: failureText(p) }),
      });
    } else if (p.status === 'CANCELED') {
      void navigate(routes.search, {
        replace: true,
        state: withNotice({ tone: 'info', text: SEARCH_CANCELED_TEXT }),
      });
    }
  }, [notReady, progress.data, navigate, searchId, versionNo]);

  const v = version.data;
  const c = combination.data;
  const o = offers.data;
  const rows = useMemo(() => (v ? requestRows(v) : undefined), [v]);
  const flights = useMemo(() => (o ? offerViews(o) : undefined), [o]);
  // 더 본 항공권(moreFlights): 표 아래 [더보기]로 펼친다. 고르는 방법은 같아서 고르기 · [선택한 조합]은 둘을 함께 본다
  const more = useMemo(() => (o ? moreOfferViews(o) : []), [o]);
  const choosable = useMemo(() => (flights ? [...flights, ...more] : undefined), [flights, more]);
  const picks = useMemo(() => (o ? aiPickViews(o) : []), [o]);
  const alternatives = useMemo(() => (o ? alternativeViews(o) : []), [o]);
  // 상태를 다시 읽는 것은 ResultAutoPay 가 한다. 여기서는 받은 것만 본다
  const autoPay = useSearchAutoPayment(useSignedInUser()?.userId, searchKey, () => false);
  const stop = useStopAsk({
    auto: autoPay.data?.autoPayment,
    loading: autoPay.isLoading,
    stale: autoPay.isError,
    reread: async () => (await autoPay.refetch({ cancelRefetch: false })).data?.autoPayment,
  });
  // 이 검색을 이미 자동 결제하는 중이거나 결제했으면 조건부 자동 결제를 권하지 않는다. 확인하지 못했을 때도 권하지 않는다
  const paid = autoPay.data?.autoPayment;
  const offerWatch = autoPay.isSuccess && (!paid || autoPayUnpaid(paid));
  const choice = useOfferChoice(searchKey, choosable, c, (run) => stop.before('combination', run), [
    ...picks,
    ...alternatives,
  ]);
  const comboPick = {
    flightId: choice.pick.flightId,
    stayId: choice.pick.stayId,
    onPick: choice.pickCombo,
  };
  const picked = c
    ? summaryOf(
        c,
        v?.adultCount ?? o?.adultCount,
        o ? [...o.flights, ...moreOfferFlights(o)] : undefined,
      )
    : undefined;
  const time = clockText(o?.priceCheckedAt ?? v?.priceCheckedAt ?? v?.completedAt ?? c?.selectedAt);
  const ver = time ? `v${versionNo} ${time}` : `v${versionNo}`;
  // 고른 것을 바꾼 뒤에만 바뀐 합계를 스크린리더에 알린다
  const say =
    choice.touched && c && !choice.pending
      ? `합계 ${formatKrw(c.totalAmount)}${c.budgetGap != null ? `, 예산 대비 ${gapText(c.budgetGap)}` : ''}`
      : '';
  const roundTrip = o ? o.flights.some((f) => f.inbound) : true;
  const trip = roundTrip ? '왕복' : '편도';
  const adults = v?.adultCount ?? o?.adultCount;
  const head = revised
    ? '조건을 바꿔 다시 찾았습니다'
    : flights
      ? `항공권 ${flights.length}건을 찾았습니다`
      : '항공권과 숙소 조합을 찾았습니다';

  // 왼쪽: 다시 찾은 결과의 안내 · 요청 표 · 항공권 표
  const top =
    revised && v ? (
      <Note tone="b" icon="renew">
        <div className="g2">
          <span className="w6 c1">수정 요청을 반영해 다시 검색했습니다.</span>
          {v.changeSummary && <span>{v.changeSummary}</span>}
        </div>
      </Note>
    ) : null;

  let table: ReactNode;
  if (flights && o && o.status === 'COMPLETED') {
    const basic = (
      <div className="g16">
        <OptionTable
          flights={flights}
          more={more}
          meta={adults != null ? `${trip}, 성인 ${adults}명` : trip}
          at={stampText(o.priceCheckedAt)}
          fare={`${trip} 요금`}
          ctl={choice.pick}
        />
        <Alternatives notice={o.alternativesNotice} combos={alternatives} {...comboPick} />
      </div>
    );
    if (!flights.length) {
      table = (
        <Empty text="조건에 맞는 항공권을 찾지 못했습니다. 문장을 고쳐 다시 검색해 주세요." />
      );
    } else if (o.aiPicks) {
      table = (
        <Tabs
          label="추천 방식"
          tabs={[
            { key: 'basic', label: '기본 추천', panel: basic },
            {
              key: 'taste',
              label: '취향 반영',
              panel: (
                <AiPicksPanel
                  status={o.aiPicks.status}
                  summary={o.aiPicks.summary}
                  combos={picks}
                  {...comboPick}
                />
              ),
            },
          ]}
        />
      );
    } else {
      table = basic;
    }
  } else if (!notReady) {
    // 끝나지 않은 검색(진행 중 · 실패 · 취소)은 조합 확인이 검색 중 · 새 검색 화면으로 보낸다. 그 사이에는 불러오는 중으로 둔다
    table = <Pending error={offers.isError ? offers.error : undefined} what="항공권 목록" />;
  }

  // 오른쪽: 선택한 조합 · 테스트 요금 안내 · 검색 기록
  let aside: ReactNode;
  if (c && picked) {
    const versions: HistoryRow[] | undefined = history.data?.map((h) => ({
      v: `v${h.versionNo}`,
      at: clockText(h.startedAt),
      text: h.revisionRequest ?? '첫 검색',
      to:
        h.versionNo === versionNo
          ? undefined
          : searchPaths.results({ searchId, versionNo: h.versionNo }),
    }));
    aside = (
      <>
        <SummaryPanel
          sum={picked.sum}
          budget={c.budgetAmount ?? null}
          pax={picked.pax}
          say={say}
          ver={ver}
          cta={CTA}
          to={searchPaths.places(searchKey)}
          foot={FOOT}
          busy={choice.pending}
        />
        <ResultPriceWatch searchKey={searchKey} offer={offerWatch} />
        {choice.error != null && (
          <div role="alert">
            <Note tone="y" icon="warning--alt">
              {apiErrorText(
                choice.error,
                '조합을 바꾸지 못했습니다. 마지막으로 고른 조합을 그대로 둡니다.',
              )}
            </Note>
          </div>
        )}
        <Note tone="y" icon="information">
          {o?.dataNotice || TEST_PRICE_NOTICE}
        </Note>
        {revised && versions && versions.length > 0 && <HistoryPanel versions={versions} />}
      </>
    );
  } else if (notReady && progress.data?.status === 'COMPLETED') {
    aside = <Empty text="조건에 맞는 조합을 찾지 못했습니다. 문장을 고쳐 다시 검색해 주세요." />;
  } else if (notReady) {
    aside = <Pending error={progress.isError ? progress.error : undefined} what="선택한 조합" />;
  } else {
    aside = (
      <Pending error={combination.isError ? combination.error : undefined} what="선택한 조합" />
    );
  }

  return (
    <>
      <title>검색 결과 | Trupass</title>
      <AppHeader on="새 검색" />
      <main className="main">
        <div className="cx g24">
          <PageHead head={head} current={1} />
          <ResultAutoPay searchKey={searchKey} />
          {v?.destinationInfo ? (
            <TravelBadges info={v.destinationInfo} at={stampText(v.destinationInfo.checkedAt)} />
          ) : null}
          <div className="two">
            <div className="two-m">
              {top}
              {rows ? (
                <RequestPanel data={rows} />
              ) : (
                <Pending error={version.isError ? version.error : undefined} what="검색 조건" />
              )}
              {table}
            </div>
            <aside className="two-r stick">{aside}</aside>
          </div>
        </div>
      </main>
      <AppFooter />
      {stop.ask}
      <Bottom
        dock={
          <Dock
            placeholder={revised ? DOCK_TEXT.placeholder2 : DOCK_TEXT.placeholder}
            hint={
              revise.isError
                ? apiErrorText(
                    revise.error,
                    '다시 검색하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
                  )
                : DOCK_TEXT.hint
            }
            examples={DOCK_TEXT.examples}
            busy={revise.isPending}
            onSubmit={(text) =>
              stop.before('revision', () =>
                revise
                  .mutateAsync(text, {
                    onSuccess: (started) =>
                      void navigate(
                        searchPaths.progress({ searchId, versionNo: started.versionNo }),
                      ),
                  })
                  // 실패한 까닭은 아래 칸이 revise.error 로 보여 준다
                  .catch(() => {}),
              )
            }
          />
        }
        bar={
          c && picked ? (
            <CtaBar
              total={c.totalAmount}
              pax={picked.pax}
              label={CTA}
              to={searchPaths.places(searchKey)}
            />
          ) : undefined
        }
      />
    </>
  );
}
