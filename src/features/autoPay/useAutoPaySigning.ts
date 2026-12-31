import { useEffect, useRef, useState } from 'react';
import { useLeave } from '@/app/layout/useLeave';
import { routes } from '@/app/routes';
import type { AutoPayStart, Sentences } from '@/features/search/useStartSearch';
import { prepareAutoPaymentSigning, type AutoPaymentTerms } from '@/shared/api/autoPayment';
import { ApiError } from '@/shared/api/client';
import type { TermsSigning } from '@/shared/api/signing';
import { session } from '@/shared/auth/session';
import { assertPasskey } from '@/shared/lib/passkey';
import type { BlockGuide } from './blocked';
import { ceremonyFailure, prepareFailure } from './signMessages';
import type { AutoPayRequest } from './useAutoPayChoice';

interface Review {
  owner: number;
  signing: TermsSigning<AutoPaymentTerms>;
  /** 패스키 창을 띄웠다 */
  asserting: boolean;
  /** 패스키 창을 닫아 멈췄다. 같은 내용에 다시 서명할 수 있다 */
  failure: string | null;
}

/**
 * 자동 결제를 켜고 검색하기 전의 서명: 조건 확인(서명 준비) → 서명할 내용 → 패스키 → onSigned 로 검색 시작.
 * - 서명하기 전에는 검색도 시작하지 않는다. 멈추거나 실패하면 적은 문장과 고른 값은 그대로다.
 * - 검색은 서버가 확정한 문장으로 시작한다. 서명한 문장과 다르면 서버가 거절한다.
 * - owner: 자동 결제를 켠 사람. 그사이 꺼졌거나 다른 사람으로 바뀌면 서명할 내용을 버린다.
 * - 서명은 한 번만 보낸다. 거절됐거나 응답을 받지 못했으면 여기에 남은 것이 없으므로 조건 확인부터 다시 한다.
 */
export function useAutoPaySigning(
  owner: number | undefined,
  onSigned: (sentences: Sentences, auto: AutoPayStart) => void,
) {
  const leave = useLeave();
  const [review, setReview] = useState<Review | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<BlockGuide | null>(null);
  const working = useRef(false);
  // 패스키 창이 떠 있는 사이 화면을 떠났거나 owner 가 바뀌었으면, 서명이 끝나도 검색을 시작하지 않는다
  const attempt = useRef(0);
  useEffect(
    () => () => {
      attempt.current += 1;
    },
    [owner],
  );
  // 화면을 떠났는지만 본다. 로그인이 풀려 owner 가 바뀐 것이면 로그인 화면으로 보내야 하므로 attempt 로 보지 않는다
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  if (review && review.owner !== owner) setReview(null);

  const prepare = async (sentences: Sentences, { owner: startedBy, terms }: AutoPayRequest) => {
    if (working.current) return;
    working.current = true;
    setProblem(null);
    setPreparing(true);
    try {
      const signing = await prepareAutoPaymentSigning(startedBy, {
        flightSentence: sentences.flight,
        staySentence: sentences.stay,
        experienceSentence: sentences.exp,
        ...terms,
      });
      setReview({ owner: startedBy, signing, asserting: false, failure: null });
    } catch (error) {
      if (!here.current) return;
      if (error instanceof ApiError && error.status === 401 && !session.get()) leave(routes.login);
      else setProblem(prepareFailure(error));
    } finally {
      working.current = false;
      setPreparing(false);
    }
  };

  /** 패스키 창을 띄우므로 사용자 동작(클릭) 안에서 부른다 */
  const sign = async () => {
    if (!review || working.current) return;
    working.current = true;
    const { signing } = review;
    const mine = attempt.current;
    const { signingRequestId, terms, publicKey } = signing;
    setReview({ ...review, asserting: true, failure: null });
    try {
      const credential = await assertPasskey(publicKey);
      if (mine !== attempt.current) return;
      setReview(null);
      onSigned(
        { flight: terms.flightSentence, stay: terms.staySentence, exp: terms.experienceSentence },
        { owner: review.owner, autoPayment: { signingRequestId, credential: { ...credential } } },
      );
    } catch (error) {
      if (mine !== attempt.current) return;
      const { again, text } = ceremonyFailure(error);
      setReview(again ? { ...review, asserting: false, failure: text } : null);
      if (!again) setProblem({ text });
    } finally {
      working.current = false;
    }
  };

  return {
    review,
    /** 서명할 내용을 받는 중 */
    preparing,
    /** 서명하지 못한 까닭. 검색은 시작하지 않았다 */
    problem,
    prepare,
    sign,
    /** [고치기]: 검색하지 않고 돌아간다 */
    close: () => setReview(null),
    clear: () => setProblem(null),
  };
}
