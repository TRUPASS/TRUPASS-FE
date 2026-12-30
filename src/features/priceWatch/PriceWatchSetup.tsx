import { useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { routes } from '@/app/routes';
import { BlockNote } from '@/features/autoPay/BlockNote';
import { blockGuide, type BlockGuide } from '@/features/autoPay/blocked';
import { TestPaymentNote } from '@/features/autoPay/TestPaymentNote';
import { DEFAULT_WAIT } from '@/features/autoPay/WaitField';
import { UNSUPPORTED_MESSAGE } from '@/features/passkey/messages';
import { usePickTravelers } from '@/features/pay/usePickTravelers';
import { findChosen } from '@/features/results/view';
import { apiErrorText } from '@/features/search/progressText';
import { searchPaths } from '@/features/search/searchRef';
import { useMyAutoPayment } from '@/shared/api/queries/autoPayments';
import { useMyMandate } from '@/shared/api/queries/mandates';
import { activeWatch, usePriceWatches } from '@/shared/api/queries/priceWatches';
import { useCombination, useSearchOffers, type SearchKey } from '@/shared/api/queries/searches';
import { useSeoulToday } from '@/shared/hooks/useSeoulToday';
import { isPasskeySupported } from '@/shared/lib/passkey';
import { Button } from '@/shared/ui/Button';
import { Note, Spinner } from '@/shared/ui/Status';
import { PriceWatchForm } from './PriceWatchForm';
import { PriceWatchSide } from './PriceWatchSide';
import {
  deadlineRange,
  FIELD_ID,
  readWatchDraft,
  type WatchDraft,
  type WatchErrors,
  type WatchField,
} from './terms';
import { usePriceWatchSigning } from './usePriceWatchSigning';
import { tripDates, WATCH_NAME } from './view';

const INITIAL: WatchDraft = {
  target: '',
  deadline: '',
  interval: 12,
  hour: 9,
  waitMinutes: DEFAULT_WAIT,
  nightAgreed: false,
  agreed: false,
};

/**
 * 조건부 자동 결제 걸기: 끝난 검색(searchKey)의 조건에 목표가 · 기한 · 시간대를 더해 서명한다.
 * 여행 날짜와 지금 합계는 고른 조합에서 읽는다. 서버가 확정한 조건은 서명할 내용에 그대로 보여 준다.
 */
export function PriceWatchSetup({ owner, searchKey }: { owner: number; searchKey: SearchKey }) {
  const navigate = useNavigate();
  const today = useSeoulToday();
  const results = searchPaths.results(searchKey);
  const mine = useMyAutoPayment(owner);
  const watches = usePriceWatches(owner);
  const combination = useCombination(searchKey.searchId, searchKey.versionNo);
  const offers = useSearchOffers(searchKey.searchId, searchKey.versionNo);
  const mandate = useMyMandate();
  const selection = usePickTravelers(searchKey);
  const [draft, setDraft] = useState(INITIAL);
  /** 한 번이라도 제출했다. 그때부터 칸별 에러를 보여 주고, 고치는 대로 지운다 */
  const [tried, setTried] = useState(false);
  /** 서명하기 전에 있던 것들. 응답을 받지 못했을 때 새로 걸린 것을 가려낸다 */
  const before = useRef<ReadonlySet<number>>(new Set());
  const flow = usePriceWatchSigning(owner, {
    onDone: () => void navigate(routes.priceWatches, { replace: true }),
    look: async () => {
      const { data, error } = await watches.refetch();
      if (error || !data) throw error ?? new Error('목록을 읽지 못했습니다');
      // 확인하기 전에 이미 결제했거나 끝났을 수 있으므로 끝난 것도 본다
      return (
        activeWatch(data) ??
        data.find(
          (w) =>
            !before.current.has(w.priceWatchId) &&
            w.sourceSearchId === searchKey.searchId &&
            w.sourceVersionNo === searchKey.versionNo,
        )
      );
    },
  });

  const c = combination.data;
  const o = offers.data;
  // 서버는 처음 검색한 날짜로 다시 검색한다. 날짜를 바꾼 대안을 골랐으면 그 항공권이 아니라 목록의 항공권에서 날짜를 읽는다
  const listed = [...(o?.flights ?? []), ...(o?.moreFlights ?? [])];
  const flight =
    listed.find((f) => f.flightOfferId === c?.flight.flightOfferId) ??
    listed[0] ??
    (c && findChosen(o, c.flight.flightOfferId, c.stay.stayOfferId).flight);
  const version = selection.version.data;
  const arrival = version?.conditions.find(
    (x) => x.category === 'FLIGHT' && x.label.startsWith('도착'),
  );
  // "도쿄(TYO)" → "도쿄"
  const destination = arrival?.value.replace(/\s*\(.*\)$/, '') || null;
  const departure = flight?.outbound.departingAt.slice(0, 10);
  const dates = departure
    ? tripDates(departure, flight?.inbound?.departingAt.slice(0, 10) ?? null)
    : '';
  const active = activeWatch(watches.data);

  const shell = (children: ReactNode) => (
    <>
      <div className="g10">
        <div className="pt">
          <h1 className="t-h1">{WATCH_NAME}</h1>
        </div>
        <p className="t-md c2 mw720 num">
          {[
            [destination, dates, selection.need !== null && `성인 ${selection.need}명`]
              .filter(Boolean)
              .join(' · '),
            '같은 조건으로 다시 검색해 합계가 목표가 이하가 되면 결제합니다.',
          ]
            .filter(Boolean)
            .join('. ')}
        </p>
      </div>
      {children}
    </>
  );
  const stop = (guide: BlockGuide) => shell(<BlockNote {...guide} />);
  const toResults = { label: '검색 결과로', to: results };

  const failed = [mine, watches, combination, offers, selection.version].filter(
    (q) => q.isError && !q.data,
  );
  if (failed.length > 0) {
    return shell(
      <div className="g12" role="alert">
        <p className="t-md">
          {apiErrorText(failed[0]!.error, '조건을 정하는 데 필요한 내용을 불러오지 못했습니다.')}
        </p>
        <div className="row g8">
          <Button icon="renew" onClick={() => failed.forEach((q) => void q.refetch())}>
            다시 시도
          </Button>
          <Button kind="txt" to={results}>
            검색 결과로
          </Button>
        </div>
      </div>,
    );
  }
  if (!mine.data || !watches.data || !c || !o || !version) {
    return shell(
      <div className="row g8" role="status">
        <Spinner />
        <span className="t-md c2">검색한 조건을 불러오는 중입니다</span>
      </div>,
    );
  }
  const working = flow.step !== 'edit' && flow.step !== 'preparing';
  // 서명하는 사이 목록이 새로 와도 화면을 바꾸지 않는다. 걸렸으면 onDone 이 옮긴다
  if (!working) {
    if (!mine.data.available) {
      return stop({ text: '지금은 조건부 자동 결제를 걸 수 없습니다.', link: toResults });
    }
    if (active) {
      return stop({
        text: '이미 걸어 둔 조건부 자동 결제가 있습니다. 한 번에 하나만 걸 수 있습니다.',
        link: { label: '걸어 둔 것 보기', to: routes.priceWatches },
      });
    }
    // 기다리는 자동 결제(AUTOPAY409_1)는 조건부 자동 결제를 막지 않는다
    if (mine.data.blocked && mine.data.blocked.code !== 'AUTOPAY409_1') {
      return stop(blockGuide(mine.data.blocked, mine.data.pending));
    }
    if (!isPasskeySupported()) return stop({ text: UNSUPPORTED_MESSAGE, link: toResults });
  }
  const unknown = flow.step === 'unknown' && (
    <div role="alert">
      <Note tone="y" icon="warning--alt">
        <div className="g8">
          <span>응답을 받지 못해 걸렸는지 알 수 없습니다. 다시 걸기 전에 먼저 확인해 주세요.</span>
          <div className="row">
            <Button size="sm" icon="renew" onClick={flow.check}>
              걸렸는지 확인
            </Button>
          </div>
        </div>
      </Note>
    </div>
  );
  const range = departure ? deadlineRange(today, departure) : null;
  if (!range) {
    // 서명을 보낸 뒤 날이 바뀌어 기한이 없어졌어도, 이미 보낸 것의 결과는 확인하게 한다
    if (unknown) return shell(unknown);
    if (flow.step === 'signing' || flow.step === 'checking') {
      return shell(
        <div className="row g8" role="status">
          <Spinner />
          <span className="t-md c2">걸렸는지 확인하는 중입니다</span>
        </div>,
      );
    }
    return stop({
      text: departure
        ? '출발일이 가까워 조건부 자동 결제를 걸 수 없습니다. 기한은 출발 전날까지 정할 수 있습니다.'
        : '고른 항공권의 날짜를 확인할 수 없어 조건부 자동 결제를 걸 수 없습니다.',
      link: toResults,
    });
  }

  const read = readWatchDraft(draft, { total: c.totalAmount, range });
  const errors: WatchErrors = {
    ...('errors' in read && read.errors),
    ...(selection.blocker && { travelers: selection.blocker }),
  };
  const submit = () => {
    setTried(true);
    const first = (Object.keys(FIELD_ID) as WatchField[]).find((field) => errors[field]);
    if (first || !('terms' in read)) {
      if (first) document.getElementById(FIELD_ID[first])?.focus();
      return;
    }
    void flow.prepare({ ...searchKey, travelerIds: selection.ids, ...read.terms });
  };

  return shell(
    <>
      <TestPaymentNote />
      {flow.problem && (
        <div role="alert">
          <BlockNote {...flow.problem} />
        </div>
      )}
      {unknown}
      <div className="two">
        <PriceWatchForm
          draft={draft}
          onChange={(changes) => setDraft((now) => ({ ...now, ...changes }))}
          errors={tried ? errors : {}}
          total={c.totalAmount}
          range={range}
          selection={selection}
          mandate={mandate}
          step={flow.step}
          onSubmit={submit}
          onEdit={flow.edit}
        />
        <PriceWatchSide
          terms={flow.signing?.terms ?? null}
          draft={draft}
          trip={{ destination, dates }}
          travelers={selection.query.data?.travelers ?? []}
          picked={selection.ids}
          step={flow.step}
          failure={flow.failure}
          onSign={() => {
            before.current = new Set(watches.data?.map((w) => w.priceWatchId));
            void flow.sign();
          }}
        />
      </div>
    </>,
  );
}
