import { useState } from 'react';
import { searchApiOn } from '@/features/search/searchRef';
import { useMyAutoPayment } from '@/shared/api/queries/autoPayments';
import { useMyMandate } from '@/shared/api/queries/mandates';
import { useTravelers } from '@/shared/api/queries/travelers';
import type { Traveler } from '@/shared/api/travelers';
import { useSignedInUser } from '@/shared/auth/member';
import { useSession } from '@/shared/auth/session';
import { useSeoulToday } from '@/shared/hooks/useSeoulToday';
import type { Schemas } from '@/shared/api/client';
import { blockGuide } from './blocked';
import { DEFAULT_WAIT } from './WaitField';

/** 한 번에 고를 수 있는 여행자 수 (계약: 1~10명) */
export const TRAVELERS_MAX = 10;

/** 켠 채로 시작하면 일어나는 일. 시작하는 칸 바로 아래에 적는다 */
export const autoPayPromise = (waitMinutes: number) =>
  `검색을 누르면 패스키로 서명한 뒤 검색을 시작합니다. 검색이 끝나면 1순위 조합을 메일로 알리고 ${waitMinutes}분 뒤 등록한 카드로 결제합니다.`;

interface Choice {
  owner: number;
  /** 켤 때의 로그인 (Session.signedInAt) */
  signedInAt: number | undefined;
  on: boolean;
  /** 고른 여행자. 아직 고르지 않았으면 null (본인) */
  chosen: number[] | null;
  agreed: boolean;
  /** 안내 메일을 보낸 뒤 결제하기까지 기다리는 시간 (분) */
  waitMinutes: number;
}

/** 켠 사람과, 서명할 조건 가운데 스위치 칸에서 정한 것. 문장은 시작할 때 더한다 */
export interface AutoPayRequest {
  owner: number;
  terms: Required<
    Pick<Schemas['AutoPaymentSigningBody'], 'travelerIds' | 'waitMinutes' | 'personalInfoAgreed'>
  >;
}

/**
 * 새 검색의 자동 결제 스위치. 검색할 때마다 직접 켜야 하므로 이 화면의 상태로만 두고 주소나 저장소에 남기지 않는다.
 * - 서버가 열었다고 답했을 때만 보인다(shown). 켜 둔 사이 닫혔거나 확인하지 못하면 끄고, 껐다는 것을 알린다(closed).
 * - 켤 수 없는 까닭(blocked)이 켠 뒤에 생기면 끄지 않고 그대로 둔다. blocker 가 있으면 시작하지 않고 사용자가 정하게 한다.
 */
export function useAutoPayChoice() {
  const owner = useSignedInUser()?.userId;
  const signedInAt = useSession()?.signedInAt;
  const today = useSeoulToday();
  const mine = useMyAutoPayment(searchApiOn ? owner : undefined);
  const shown = mine.isSuccess && mine.data.available;
  const blocked = mine.data?.blocked ? blockGuide(mine.data.blocked, mine.data.pending) : null;

  const [choice, setChoice] = useState<Choice | null>(null);
  const [closed, setClosed] = useState(false);
  /** 켠 채로 시작하려다 막혔다 */
  const [held, setHeld] = useState(false);
  // 다른 사람으로 바뀌면 앞 사람이 켠 것과 고른 여행자를 버린다. 다른 탭에서 로그아웃했다가 같은 사람이 다시 로그인해도 다시 켜게 한다
  const own = choice?.owner === owner && choice?.signedInAt === signedInAt ? choice : null;
  if (choice && !own) {
    setChoice(null);
    setClosed(false);
  }
  if (own?.on && !shown) {
    setChoice({ ...own, on: false, agreed: false });
    setClosed(true);
  }
  const on = shown && (own?.on ?? false);
  const update = (change: Partial<Choice>) => {
    if (owner === undefined) return;
    setChoice({
      owner,
      signedInAt,
      on: false,
      chosen: null,
      agreed: false,
      waitMinutes: DEFAULT_WAIT,
      ...own,
      ...change,
    });
  };

  const travelers = useTravelers({ enabled: on });
  const mandate = useMyMandate({ enabled: on });
  const list = travelers.data?.travelers;
  // 그사이 지워진 여행자는 뺀다
  const picked = (own?.chosen ?? (list ?? []).filter((t) => t.self).map((t) => t.travelerId))
    .map((id) => list?.find((t) => t.travelerId === id))
    .filter((t): t is Traveler => t !== undefined);
  const ids = picked.map((t) => t.travelerId);
  const agreed = own?.agreed ?? false;
  const waitMinutes = own?.waitMinutes ?? DEFAULT_WAIT;

  /** 켠 채로는 시작할 수 없는 까닭. 없으면 null */
  const blocker = blocked
    ? blocked.text
    : !list
      ? travelers.isError
        ? '여행자 목록을 불러오지 못해 자동 결제를 켠 채로 시작할 수 없습니다.'
        : '여행자를 불러오는 중입니다.'
      : ids.length === 0
        ? '자동 결제로 예약할 여행자를 골라 주세요.'
        : picked.some((t) => !t.passport)
          ? '여권 정보가 없는 여행자가 있습니다. 여권 정보를 넣거나 다른 여행자를 골라 주세요.'
          : !agreed
            ? '항공사와 숙소에 여행자 정보를 제공하는 데 동의해 주세요.'
            : !mandate.data || mandate.isError
              ? mandate.isFetching
                ? '결제할 카드와 한도를 확인하는 중입니다.'
                : '결제할 카드와 한도를 확인하지 못했습니다.'
              : null;

  const request: AutoPayRequest | null =
    on && !blocker && owner !== undefined
      ? { owner, terms: { travelerIds: ids, waitMinutes, personalInfoAgreed: agreed } }
      : null;

  return {
    shown,
    on,
    blocked,
    /** 시작하려다 막혔으면 그 까닭. 까닭이 풀리거나 스위치를 끄면 사라진다 */
    problem: on && held ? blocker : null,
    /** 시작할 수 없는데 시작하려 했다 */
    hold: () => setHeld(true),
    /** 서명할 조건. 켜지 않았거나 시작할 수 없으면 null */
    request,
    closed,
    /** 앞서 알린 것을 지운다 */
    clear: () => {
      setClosed(false);
      setHeld(false);
    },
    /** 켜고 끈다. 동의는 켤 때마다 다시 받는다 */
    turn: (next: boolean) => {
      setClosed(false);
      setHeld(false);
      update({ on: next, agreed: false });
    },
    travelers,
    picked,
    /** 고른 여행자 가운데 여권이 만료된 사람이 있다. 해외 여행이면 서버가 결제하지 않는다. 국내인지는 문장을 해석해야 알 수 있어 막지 않는다 */
    expired: picked.some((t) => t.passport && t.passport.expiresOn < today),
    ids,
    choose: (chosen: number[]) => update({ chosen }),
    agreed,
    agree: (next: boolean) => update({ agreed: next }),
    waitMinutes,
    wait: (minutes: number) => update({ waitMinutes: minutes }),
    mandate,
  };
}

export type AutoPayChoice = ReturnType<typeof useAutoPayChoice>;
