import { useEffect, useRef, useState } from 'react';
import { useLeave } from '@/app/layout/useLeave';
import { routes } from '@/app/routes';
import type { BlockGuide } from '@/features/autoPay/blocked';
import { ceremonyFailure, prepareFailure, signatureRefused } from '@/features/autoPay/signMessages';
import { resultUnknown } from '@/features/pay/approve';
import { ApiError, type Schemas } from '@/shared/api/client';
import {
  preparePriceWatchSigning,
  type PriceWatch,
  type PriceWatchTerms,
} from '@/shared/api/priceWatch';
import { useRegisterPriceWatch } from '@/shared/api/queries/priceWatches';
import type { TermsSigning } from '@/shared/api/signing';
import { session } from '@/shared/auth/session';
import { assertPasskey } from '@/shared/lib/passkey';

const REDO = '조건 확인부터 다시 해 주세요.';
/** 응답을 받지 못했고 목록에도 아직 없다 */
const NOT_SEEN: BlockGuide = {
  text: '응답을 받지 못했고, 걸렸는지 아직 확인되지 않았습니다. 잠시 뒤 관리 화면에서 확인해 주세요. 확인하기 전에는 다시 서명하지 마세요.',
  link: { label: '관리 화면에서 확인', to: routes.priceWatches },
};
/** 걸지 않았다고 분명히 답한 5xx */
const REFUSED = ['AUTOPAY503_1', 'AUTOPAY503_2', 'MANDATE500_1', 'CHECKOUT503_1'];

export type SigningStep = 'edit' | 'preparing' | 'review' | 'signing' | 'checking' | 'unknown';

/**
 * 조건부 자동 결제를 걸 때의 서명: 조건 확인(서명 준비) → 서명할 내용 → 패스키 → 걸기.
 * 서명은 한 번만 보낸다. 응답을 받지 못했으면 다시 보내지 않고 목록에서 걸렸는지 본다(look).
 * look 도 실패하면 unknown 에 머문다. 걸렸을 수 있으므로 다시 걸게 하지 않는다.
 */
export function usePriceWatchSigning(
  owner: number,
  {
    onDone,
    look,
  }: {
    onDone: () => void;
    /** 방금 보낸 것이 걸렸으면 그것. 그사이 끝났어도 준다. 읽지 못했으면 던진다 */
    look: () => Promise<PriceWatch | undefined>;
  },
) {
  const leave = useLeave();
  const register = useRegisterPriceWatch(owner);
  const [step, setStep] = useState<SigningStep>('edit');
  const [signing, setSigning] = useState<TermsSigning<PriceWatchTerms> | null>(null);
  /** 조건을 확인하지 못했거나 걸지 못한 까닭 */
  const [problem, setProblem] = useState<BlockGuide | null>(null);
  /** 패스키 창을 닫아 멈췄다. 같은 내용에 다시 서명할 수 있다 */
  const [failure, setFailure] = useState<string | null>(null);
  const working = useRef(false);
  // 조건을 확인하거나 패스키 창이 떠 있는 사이 이 화면을 떠났으면 아무것도 하지 않고, 거는 사이 떠났으면 다음 화면으로 데려가지 않는다
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const back = (why: BlockGuide | null) => {
    setSigning(null);
    setFailure(null);
    setProblem(why);
    setStep('edit');
  };
  const done = () => {
    if (here.current) onDone();
  };

  const prepare = async (body: Schemas['PriceWatchSigningBody']) => {
    if (working.current) return;
    working.current = true;
    setProblem(null);
    setStep('preparing');
    try {
      setSigning(await preparePriceWatchSigning(owner, body));
      setStep('review');
    } catch (error) {
      if (!here.current) return;
      if (error instanceof ApiError && error.status === 401 && !session.get()) leave(routes.login);
      else back(prepareFailure(error));
    } finally {
      working.current = false;
    }
  };

  /** 보낸 서명의 결과를 모를 때: 걸렸으면 끝낸다. 보이지 않아도 서버가 아직 거는 중일 수 있어, 걸리지 않았다고 하지 않는다 */
  const check = async () => {
    setStep('checking');
    try {
      if (await look()) done();
      else back(NOT_SEEN);
    } catch {
      setStep('unknown');
    }
  };

  /** 패스키 창을 띄우므로 사용자 동작(클릭) 안에서 부른다 */
  const sign = async () => {
    if (!signing || working.current) return;
    working.current = true;
    setFailure(null);
    setStep('signing');
    try {
      let credential;
      try {
        credential = await assertPasskey(signing.publicKey);
      } catch (error) {
        const { again, text } = ceremonyFailure(error);
        if (again) {
          setFailure(text);
          setStep('review');
        } else back({ text });
        return;
      }
      if (!here.current) return;
      try {
        await register.mutateAsync({ signingRequestId: signing.signingRequestId, credential });
        done();
      } catch (error) {
        if (resultUnknown(error, REFUSED)) await check();
        else {
          const refused = signatureRefused(error, REDO);
          back(refused ? { text: refused } : prepareFailure(error));
        }
      }
    } finally {
      working.current = false;
    }
  };

  return {
    step,
    signing,
    problem,
    failure,
    prepare,
    sign,
    check: () => void check(),
    /** [조건 고치기]: 받아 둔 서명 요청을 버린다 */
    edit: () => back(null),
  };
}
