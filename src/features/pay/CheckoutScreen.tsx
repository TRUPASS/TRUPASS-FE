import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Navigate } from 'react-router';
import { AUTO_PAYING, DirectPayNotice } from '@/features/autoPay/DirectPayNotice';
import { useStopAsk } from '@/features/autoPay/StopAsk';
import { searchPaths } from '@/features/search/searchRef';
import { useMyAutoPayment } from '@/shared/api/queries/autoPayments';
import { checkoutGone, useCheckout } from '@/shared/api/queries/checkouts';
import { queryKeys } from '@/shared/api/queries/keys';
import { useCombination, type SearchKey } from '@/shared/api/queries/searches';
import { useSignedInUser } from '@/shared/auth/member';
import { useLatestFn } from '@/shared/hooks/useLatestFn';
import { Button } from '@/shared/ui/Button';
import { Note, Spinner } from '@/shared/ui/Status';
import { ALL_AGREED, NO_AGREEMENTS } from './agreements';
import { payPaths } from './checkoutRef';
import { MandateCheck } from './MandateCheck';
import { OrderItems } from './OrderItems';
import { OrderRail } from './OrderRail';
import { OrderTerms } from './OrderTerms';
import { PayTravelers } from './PayTravelers';
import { sameOrder, type SavedOrder } from './savedDraft';
import { useCheckoutFlow } from './useCheckoutFlow';
import { usePickTravelers } from './usePickTravelers';

/** 주문에 들어가는 항목. 검색 버전에서 고른 항공권과 숙소뿐이다 */
const ORDER_ITEMS = ['FLIGHT', 'STAY'] as const;

/** 끝나지 않은 자동 결제를 다시 읽는 간격. 그사이 결제가 시작되면 직접 결제를 막아야 한다 */
const AUTO_PAY_MS = 10_000;

/** 결제 내용 · 여행자 · 권한 대조 · 동의와 금액 확인 · 승인 */
function CheckoutForm({
  searchKey,
  saved = null,
  onDraft,
}: {
  searchKey: SearchKey;
  /** 새로고침하기 전에 만들어 둔 승인 전 주문 */
  saved?: SavedOrder | null;
  /** 쓰고 있는 초안의 번호가 바뀌었다. 없으면 null */
  onDraft?: (checkoutId: number | null) => void;
}) {
  const { searchId, versionNo } = searchKey;
  const queryClient = useQueryClient();
  const combination = useCombination(searchId, versionNo);
  const selection = usePickTravelers(
    searchKey,
    saved?.draft.travelers.map((t) => t.travelerId),
  );
  const [agreed, setAgreed] = useState(NO_AGREEMENTS);
  /** 앞서 만든 초안을 이어받아 동의를 켜 두었다 */
  const [resumed, setResumed] = useState(false);
  const c = combination.data;
  // 초안을 만든 조건. 추가 선택은 주문에 들어가지 않아 넣지 않는다
  const basis = c
    ? JSON.stringify([
        c.flight.flightOfferId,
        c.stay.stayOfferId,
        c.flightAmount,
        c.stayAmount,
        selection.basis,
      ])
    : null;
  const { query } = selection;
  // 한쪽을 불러오지 못한 사이 다른 탭에서 나머지를 고쳤을 수 있다. 초안과 견줄 것이 있으면 둘 다 새로 읽는다
  const reread = () => {
    void queryClient.resetQueries({ queryKey: queryKeys.combination(searchId, versionNo) });
    void queryClient.resetQueries({ queryKey: queryKeys.travelers });
  };
  const onRetry = saved ? reread : undefined;
  const reading = combination.isFetching || query.isFetching;
  const flow = useCheckoutFlow({
    searchKey,
    basis,
    travelerIds: selection.ids,
    saved: saved?.draft ?? null,
    savedMatches:
      saved && c && query.data && !reading ? sameOrder(saved, c, selection.picked) : null,
    savedStuck: (!c && combination.isError) || (!query.data && query.isError),
    // 이 초안을 만들 때 세 가지 모두 직접 체크했다
    onResume: () => {
      setAgreed(ALL_AGREED);
      setResumed(true);
    },
    onDraft,
  });
  const { draft, busy, unsure } = flow;
  // 직접 결제하면 기다리던 자동 결제가 멈춘다. 다른 검색의 것이어도 같다. 조회하지 못했으면 지금처럼 결제한다
  const mine = useMyAutoPayment(useSignedInUser()?.userId, (now) =>
    now?.pending ? AUTO_PAY_MS : false,
  );
  const auto = mine.data?.pending;
  const stop = useStopAsk({
    auto,
    loading: mine.isLoading,
    stale: mine.isError,
    reread: async () => (await mine.refetch({ cancelRefetch: false })).data?.pending,
  });
  // 이어받은 초안을 버렸으면 그 초안에 한 동의도 끝난다. 새 주문에는 다시 동의받는다
  if (resumed && !draft) {
    setResumed(false);
    setAgreed(NO_AGREEMENTS);
  }
  const locked = busy !== null || unsure;

  const blockers = [
    c
      ? null
      : combination.isError
        ? '고른 조합을 불러오지 못했습니다.'
        : '고른 조합을 불러오는 중입니다.',
    selection.blocker,
    agreed.flightRules && agreed.stayRules && agreed.personalInfo
      ? null
      : '규정 확인과 개인정보 제공 동의에 모두 체크해 주세요.',
    auto?.status === 'PAYING' ? AUTO_PAYING : null,
  ].filter((text): text is string => text !== null);

  // 묻거나 조회를 기다리는 사이 동의를 풀었거나 초안이 만료됐을 수 있다. 확인한 때의 값으로 한다
  const direct = useLatestFn((deed: 'quote' | 'approve') =>
    blockers.length === 0 ? flow[deed]() : undefined,
  );

  return (
    <>
      {auto && <DirectPayNotice auto={auto} stale={mine.isError} searchKey={searchKey} />}
      {stop.ask}
      <div className="two">
        <div className="two-m">
          <OrderItems
            combination={combination}
            draft={draft}
            searchKey={searchKey}
            onRetry={onRetry}
          />
          <PayTravelers selection={selection} locked={locked} draft={draft} onRetry={onRetry} />
          <MandateCheck
            total={draft?.totalAmount ?? null}
            items={draft ? draft.items.map((i) => i.category) : ORDER_ITEMS}
            searchKey={searchKey}
          />
          <OrderTerms
            value={agreed}
            onChange={setAgreed}
            sellers={c ? [c.flight.airlineName, c.stay.hotelName] : []}
            disabled={locked}
          />
        </div>
        <OrderRail
          flow={{
            ...flow,
            quote: () => stop.before('quote', () => direct('quote')),
            approve: () => stop.before('approve', () => direct('approve')),
          }}
          blockers={blockers}
          searchKey={searchKey}
        />
      </div>
    </>
  );
}

/**
 * 초안을 만들었거나 승인을 보낸 뒤 새로고침했다(주소에 checkoutId 가 있다). 새 주문을 만들기 전에 그 주문이 승인됐는지부터 본다.
 * 승인됐으면 결제 진행으로 보내고, 승인 전이면 함께 온 초안으로 같은 화면을 다시 그린다.
 * 초안이 없거나(읽지 못함 포함) 없는 주문이면 처음부터 확인하게 한다.
 * 그 뒤로도 다른 탭에서 승인됐는지 계속 보다가, 새 초안을 만들면 그만 본다(새 주문을 승인하는 중에 화면을 옮기지 않는다).
 */
function ResumeOrder({ checkoutId, searchKey }: { checkoutId: number; searchKey: SearchKey }) {
  /** 화면이 지금 쓰는 초안의 번호 */
  const [using, setUsing] = useState<number | null>(checkoutId);
  /** 새 초안을 만든 적이 있다. 그 초안을 버려도 앞 주문을 다시 보지 않는다 */
  const [replaced, setReplaced] = useState(false);
  if (!replaced && using !== null && using !== checkoutId) setReplaced(true);
  const { data, error, errorUpdateCount, isFetchedAfterMount } = useCheckout(
    replaced ? null : checkoutId,
    { watchDraft: true },
  );
  /** 이 주문은 승인되지 않은 것을 확인했다(이어받을 초안). 그 뒤의 다시 읽기가 실패해도 쓰던 화면을 닫지 않는다 */
  const [cleared, setCleared] = useState<{ saved: SavedOrder | null } | null>(null);

  // 초안과 견줄 조합과 여행자는 새로 읽는다: 이 탭에 받아 둔 값이면 다른 탭에서 바꾼 것을 모른다
  const queryClient = useQueryClient();
  const { searchId, versionNo } = searchKey;
  useEffect(() => {
    queryClient.removeQueries({ queryKey: queryKeys.combination(searchId, versionNo) });
    queryClient.removeQueries({ queryKey: queryKeys.travelers });
  }, [queryClient, searchId, versionNo]);

  if (data && data.status !== 'DRAFT') {
    return <Navigate to={payPaths.paying(checkoutId, searchKey)} replace />;
  }
  // 화면을 연 뒤에 새로 받은 답만 믿는다: 다시 읽기가 실패하면 앞서 받아 둔 '승인 전'이 그대로 남아 있을 수 있다
  const unapproved = (data && isFetchedAfterMount && !error) || checkoutGone(error);
  if (unapproved && !cleared) {
    const draft = error ? null : data?.draft;
    setCleared({ saved: draft && data ? { draft, createdAt: data.createdAt } : null });
  }
  // 버린 초안(여행자 정보가 들어 있다)을 화면의 상태에도 남기지 않는다
  if (cleared?.saved && using !== checkoutId) setCleared({ saved: null });
  if (cleared) {
    return <CheckoutForm searchKey={searchKey} saved={cleared.saved} onDraft={setUsing} />;
  }
  return (
    <section className="pnl">
      <div className="pnl-b g12">
        <div className="row g8" role="status">
          <Spinner />
          <span className="t-md c2">앞서 승인한 주문이 있는지 확인하는 중입니다</span>
        </div>
        {errorUpdateCount > 0 && (
          <>
            <Note>
              주문 상태를 불러오지 못해 다시 확인하고 있습니다. 이미 결제가 시작됐을 수 있어 확인한
              뒤에 이어서 진행합니다.
            </Note>
            <div className="row g8">
              <Button to={searchPaths.results(searchKey)}>검색 결과로</Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

/** 로그인한 사람의 결제 확인. 주소의 검색 버전에서 고른 조합을 주문으로 만들어 승인한다 */
export function CheckoutScreen({
  searchKey,
  checkoutId,
}: {
  searchKey: SearchKey;
  /** 화면을 연 때 주소에 적혀 있던 주문 (초안을 만들었거나 승인을 보낸 뒤 새로고침한 경우) */
  checkoutId: number | null;
}) {
  // 이 화면이 초안을 만들며 주소에 적은 번호가 아니라, 처음 연 때의 번호만 본다
  const [resuming] = useState(checkoutId);
  return resuming === null ? (
    <CheckoutForm searchKey={searchKey} />
  ) : (
    <ResumeOrder checkoutId={resuming} searchKey={searchKey} />
  );
}
