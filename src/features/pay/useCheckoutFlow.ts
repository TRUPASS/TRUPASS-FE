import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  createCheckout,
  getCheckout,
  type CheckoutDraft,
  type CheckoutProgress,
} from '@/shared/api/checkout';
import { checkoutGone, useCheckoutDraft, useKeepCheckout } from '@/shared/api/queries/checkouts';
import { queryKeys } from '@/shared/api/queries/keys';
import type { SearchKey } from '@/shared/api/queries/searches';
import { useSignedInUser } from '@/shared/auth/member';
import { session } from '@/shared/auth/session';
import { ApprovalUnknownError, approveDraft } from './approve';
import { payPaths, readCheckoutId, withCheckoutId } from './checkoutRef';
import { checkoutProblem, type CheckoutProblem } from './messages';

/** 지금 하는 일: 금액 확인(초안 만들기) · 승인 · 승인됐는지 확인 */
type Work = 'quote' | 'approve' | 'check';
/** resume: 새로고침하고 다시 받은 초안을 쓸 수 있는지 보는 중 */
export type CheckoutBusy = Work | 'resume';

const EXPIRED: CheckoutProblem = {
  message: '견적 유효시간이 지났습니다. 결제 금액을 다시 확인해 주세요.',
  soft: true,
};
const CHANGED: CheckoutProblem = {
  message: '탑승객 · 투숙객이나 고른 조합이 바뀌었습니다. 결제 금액을 다시 확인해 주세요.',
  soft: true,
};
const NOT_APPROVED: CheckoutProblem = {
  message: '아직 승인되지 않았습니다. 결제되지 않았으니 다시 승인해 주세요.',
  soft: true,
};
const UNSURE: CheckoutProblem = {
  message:
    '승인 결과를 받지 못했습니다. 이미 결제가 시작됐을 수 있으니 다시 승인하지 말고 주문 상태를 먼저 확인해 주세요.',
};

interface FlowInput {
  searchKey: SearchKey;
  /** 초안을 만든 조건(고른 여행자 · 조합)을 적은 값. 바뀌면 받아 둔 초안을 버린다. 아직 모르면 null */
  basis: string | null;
  /** 초안에 넣을 여행자 */
  travelerIds: number[];
  /** 화면을 연 때 서버가 준 승인 전 초안 (새로고침한 경우). 이어받을 것이 없으면 null */
  saved: CheckoutDraft | null;
  /** saved 가 지금 고른 여행자 · 조합으로 만든 것인가. 아직 불러오지 못해 모르면 null */
  savedMatches: boolean | null;
  /** 여행자나 조합을 불러오지 못해 견줄 수 없다. 다시 불러오면 이어서 견준다 */
  savedStuck: boolean;
  /** saved 를 이어받았다 */
  onResume: () => void;
  /** 쓰고 있거나 견주고 있는 초안의 번호가 바뀌었다. 없으면 null */
  onDraft?: (checkoutId: number | null) => void;
}

const inTime = (draft: CheckoutDraft) => Date.parse(draft.expiresAt) > Date.now();

/**
 * 결제 확인 화면의 흐름: 금액 확인(초안) → 승인 → 결제 진행 화면.
 * - 초안은 이 화면의 상태와 쿼리 캐시(메모리)에만 둔다. 여행자 · 조합이 바뀌었거나 유효시간이 지났으면 버리고, 저절로 다시 만들지 않는다.
 * - 쓰고 있는 초안의 번호는 주소의 checkoutId 에 적고, 버리면 지운다. 새로고침하면 그 번호로 다시 받은 초안(saved)을 이어받는다.
 *   여행자 · 조합이 그때와 다르거나 유효시간이 지났으면 이어받지 않는다. 견주는 동안은 새 초안을 만들지 않는다.
 * - 패스키 창을 닫았거나 실패하면 초안은 그대로 두고 다시 승인할 수 있다.
 * - 승인을 보낸 뒤 결과를 받지 못하면 다시 보내지 않고 주문 상태를 먼저 읽는다. 읽지 못하면 확인할 때까지 승인 버튼을 잠근다.
 * - 두 번 눌러도 한 번만 보낸다(running). 화면을 떠났으면 끝난 뒤에 화면을 옮기지 않는다.
 */
export function useCheckoutFlow({
  searchKey,
  basis,
  travelerIds,
  saved,
  savedMatches,
  savedStuck,
  onResume,
  onDraft,
}: FlowInput) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const keep = useKeepCheckout();
  const [held, setHeld] = useState<{ checkoutId: number; basis: string } | null>(null);
  /** 이어받을 수 있는지 아직 견주지 않은 초안 */
  const [waiting, setWaiting] = useState(() => (saved && inTime(saved) ? saved : null));
  const [busy, setBusy] = useState<Work | null>(null);
  const [problem, setProblem] = useState<CheckoutProblem | null>(() =>
    saved && !inTime(saved) ? EXPIRED : null,
  );
  /** 승인 결과를 모른다. 주문 상태를 읽을 때까지 초안을 버리지도, 다시 승인하지도 않는다 */
  const [unsure, setUnsure] = useState(false);
  /** 지금 쓰고 있거나 견주고 있는 초안 */
  const draftId = held?.checkoutId ?? waiting?.checkoutId ?? null;
  const draft = useCheckoutDraft(draftId);
  const running = useRef(false);
  /** 결제 진행 화면으로 넘어가는 중이다. 화면이 바뀔 때까지 버튼을 다시 열지 않는다 */
  const leaving = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // 초안을 만든 뒤 여행자나 조합이 바뀌었다. 승인을 보내는 중이거나 결과를 모르면 그 결과부터 본다
  if (held && !busy && !unsure && basis !== held.basis) {
    setHeld(null);
    setProblem(CHANGED);
  }

  // 다시 받은 초안을 캐시에 넣었고 여행자 · 조합도 불러왔다: 그대로면 이어받고, 다르면 버린다
  if (waiting && draft && savedMatches !== null) {
    setWaiting(null);
    if (!inTime(waiting)) {
      // 잠든 탭에서는 아래의 만료 타이머보다 조회의 답이 먼저 올 수 있다
      setProblem(EXPIRED);
    } else if (savedMatches && basis !== null) {
      setHeld({ checkoutId: waiting.checkoutId, basis });
      onResume();
    } else {
      setProblem(CHANGED);
    }
  }

  // 화면에서 버린 초안은 캐시에서도 지운다 (여행자 이름 · 가린 여권번호가 들어 있다).
  // 만들자마자 버려 화면에 한 번도 나오지 않은 초안도 있어 그릴 때마다 본다
  const { draft: keepDraft, drop } = keep;
  const kept = useRef<number | null>(null);
  const owner = useSignedInUser()?.userId;
  useEffect(() => {
    if (!waiting) return;
    keepDraft(owner, waiting);
  }, [waiting, owner, keepDraft]);
  useEffect(() => {
    if (saved && saved.checkoutId !== draftId) drop(saved.checkoutId);
  }, [saved, draftId, drop]);
  useEffect(() => {
    if (kept.current === null || kept.current === draftId) return;
    drop(kept.current);
    kept.current = null;
  });

  // 쓰고 있는 초안을 주소에 적어 둔다: 새로고침하면 새 주문을 만들기 전에 이 주문부터 확인한다. 버린 초안의 번호는 지운다
  const noted = readCheckoutId(params);
  useEffect(() => {
    if (leaving.current || noted === draftId) return;
    setParams((now) => withCheckoutId(now, draftId), { replace: true, preventScrollReset: true });
  }, [noted, draftId, setParams]);

  useEffect(() => onDraft?.(draftId), [onDraft, draftId]);

  // 견주는 동안에 유효시간이 지난 초안도 이어받지 않는다
  const timed = waiting ?? (held ? draft : null);
  const expiresAt = timed && !busy && !unsure ? Date.parse(timed.expiresAt) : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = window.setTimeout(
      () => {
        setWaiting(null);
        setHeld(null);
        setProblem(EXPIRED);
      },
      Math.max(0, expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  /** 알릴 것을 보여 주고, 초안 버리기 · 목록 다시 불러오기를 한다 */
  const settle = (found: CheckoutProblem) => {
    setProblem(found);
    if (found.discard) setHeld(null);
    if (found.refreshTravelers) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.travelers });
    }
    if (found.refreshMandate) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.myMandate });
    }
  };

  const goPaying = (progress: CheckoutProgress) => {
    leaving.current = true;
    void navigate(payPaths.paying(progress.checkoutId, searchKey), { replace: true });
  };

  /** 한 번에 하나만 한다. 끝날 때 화면을 떠났으면 화면을 고치지 않는다 */
  const run = async (kind: Work, work: () => Promise<void>) => {
    if (running.current || leaving.current) return;
    running.current = true;
    setBusy(kind);
    setProblem(null);
    try {
      await work();
    } finally {
      running.current = false;
      if (alive.current && !leaving.current) setBusy(null);
    }
  };

  /** 주문 상태를 읽어 승인됐으면 결제 진행으로, 아니면 다시 승인할 수 있게 한다 */
  const check = async (checkoutId: number, owner: number) => {
    setBusy('check');
    try {
      const progress = await getCheckout(checkoutId, owner);
      if (!alive.current) return;
      if (progress.status === 'DRAFT') {
        setUnsure(false);
        setProblem(NOT_APPROVED);
        return;
      }
      if (keep.progress(owner, progress)) goPaying(progress);
    } catch (error) {
      if (!alive.current) return;
      if (checkoutGone(error)) {
        setUnsure(false);
        settle(checkoutProblem(error));
        return;
      }
      setUnsure(true);
      setProblem(UNSURE);
    }
  };

  /** [결제 금액 확인]: 초안을 만든다 */
  const quote = () => {
    const owner = session.get()?.user.userId;
    if (basis === null || waiting || unsure || owner === undefined) return;
    return run('quote', async () => {
      try {
        // 화면에서 직접 동의해야만 이 버튼이 눌린다
        const made = await createCheckout(
          { ...searchKey, travelerIds, personalInfoAgreed: true },
          owner,
        );
        // 다른 탭에서 조합을 바꿨으면 서버는 바뀐 조합으로 초안을 만든다. 조합을 다시 읽어, 화면에서 본 것과 다르면 초안을 버리게 한다
        const queryKey = queryKeys.combination(searchKey.searchId, searchKey.versionNo);
        await queryClient.invalidateQueries({ queryKey });
        if (!alive.current) return;
        // 다시 읽지 못했으면(실패 · 연결 끊김) 화면의 상품과 초안의 금액이 같은 조합인지 알 수 없다. 승인하게 두지 않는다
        const combination = queryClient.getQueryState(queryKey);
        if (combination?.isInvalidated !== false) {
          settle(checkoutProblem(combination?.error));
          return;
        }
        if (!keep.draft(owner, made)) return;
        kept.current = made.checkoutId;
        setHeld({ checkoutId: made.checkoutId, basis });
      } catch (error) {
        if (alive.current) settle(checkoutProblem(error));
      }
    });
  };

  /** [승인하고 결제]: 서버가 확정한 금액을 보여 준 뒤에만 부른다 */
  const approve = () => {
    const owner = session.get()?.user.userId;
    if (!held || !draft || unsure || owner === undefined) return;
    if (!inTime(draft)) {
      setHeld(null);
      setProblem(EXPIRED);
      return;
    }
    const { checkoutId } = draft;
    return run('approve', async () => {
      try {
        const progress = await approveDraft(draft, owner, () => {
          // 승인을 보낸 주문은 반드시 주소에 있어야 한다: 응답을 기다리다 새로고침해도 새 주문을 만들기 전에 이 주문부터 확인한다
          if (!alive.current) return;
          setParams((now) => withCheckoutId(now, checkoutId), {
            replace: true,
            preventScrollReset: true,
          });
        });
        if (keep.progress(owner, progress) && alive.current) goPaying(progress);
      } catch (error) {
        if (!alive.current) return;
        const found = checkoutProblem(error);
        if (error instanceof ApprovalUnknownError || found.approved) {
          await check(checkoutId, owner);
          return;
        }
        settle(found);
      }
    });
  };

  /** [주문 상태 확인]: 승인 결과를 모를 때 다시 읽는다 */
  const recheck = () => {
    const owner = session.get()?.user.userId;
    if (!held || owner === undefined) return;
    void run('check', () => check(held.checkoutId, owner));
  };

  const resuming = waiting !== null && !savedStuck;
  return {
    draft: held ? draft : null,
    busy: busy ?? (resuming ? ('resume' as const) : null),
    problem,
    unsure,
    quote,
    approve,
    recheck,
  };
}

export type CheckoutFlow = ReturnType<typeof useCheckoutFlow>;
