import { useCallback, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useLeave } from '@/app/layout/useLeave';
import { routes } from '@/app/routes';
import { signatureRefused } from '@/features/autoPay/signMessages';
import { ApiError } from '@/shared/api/client';
import { useCreateSearch, type AutoPaymentRequest } from '@/shared/api/queries/searches';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { session } from '@/shared/auth/session';
import type { PromptKey } from '@/shared/lib/prompts';
import { apiErrorText } from './progressText';
import { searchPaths } from './searchRef';

/** 문장 한 칸에 적을 수 있는 최대 글자 수 (계약: 500자 이하) */
export const SENTENCE_MAX = 500;

export type Sentences = Record<PromptKey, string>;

const NAMES: Record<PromptKey, string> = {
  flight: '항공',
  stay: '숙소',
  exp: '체험 · 여행 요구사항',
};

/**
 * 보내기 전에 확인한다. 문제가 있으면 그 이유, 괜찮으면 null. 백엔드(SearchReqDTO.Start)와 같은 규칙이다:
 * 항공 문장은 비울 수 없고, 숙소 · 체험 문장은 비워도 된다(빈 문자열로 보낸다). 셋 다 500자까지.
 */
export function sentenceProblem(sentences: Sentences): string | null {
  if (!sentences.flight) return `${NAMES.flight} 문장을 적어 주세요.`;
  for (const key of ['flight', 'stay', 'exp'] as const) {
    if (sentences[key].length > SENTENCE_MAX) {
      return `${NAMES[key]} 문장은 ${SENTENCE_MAX}자까지 적을 수 있습니다.`;
    }
  }
  return null;
}

/** 자동 결제를 켜고 시작할 때 함께 보내는 서명과 켠 사람 */
export interface AutoPayStart {
  owner: number;
  autoPayment: AutoPaymentRequest;
}

const NOT_STARTED = '검색을 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.';
/** 서명이 거절됐다. 한 번 보낸 서명은 다시 쓸 수 없다 */
const SIGN_AGAIN = '다시 검색을 눌러 조건을 확인하고 서명해 주세요.';
/** 자동 결제를 켠 요청의 응답을 받지 못했다. 서버에서는 시작됐을 수 있다 */
const UNSURE =
  '검색을 시작했는지 확인하지 못했습니다. 최근 검색과 자동 결제 상태를 확인한 뒤 다시 시도해 주세요.';

/**
 * 문장 세 개로 검색을 시작한다 (POST /searches). 받으면 검색 중 화면으로 간다.
 * - 보내는 중에는 다시 보내지 않는다.
 * - 로그인 전이면 적은 문장은 저장소(sessionStorage)에 둔 채 로그인으로 보낸다. 로그인하면 새 검색 화면이 이어서 보낸다.
 *   401 도 같다. 다만 로그인이 그대로 남아 있는데 401 이면(토큰을 바꿔 다시 보내도 거절) 오가며 돌지 않게 문구만 보인다.
 * - 그 밖의 실패(400 · 429 등)는 백엔드가 보낸 문장을 error 로 돌려준다. 적은 문장은 그대로 둔다.
 * - 자동 결제를 켰으면(autoPay) 패스키로 서명한 결과를 함께 보낸다. 서명은 한 번만 쓸 수 있어 실패해도 다시 보내지 않는다. 로그인이 풀렸으면 로그인만 하고 돌아오게 한다: 돌아와서 이어 보내면 자동 결제가 빠진
 *   검색이 되므로, 사용자가 다시 켜고 시작하게 둔다.
 */
export function useStartSearch() {
  const navigate = useNavigate();
  const leave = useLeave();
  const { mutate, isPending } = useCreateSearch();
  const sending = useRef(false);
  const [error, setError] = useState('');

  const start = useCallback(
    (sentences: Sentences, autoPay?: AutoPayStart | null) => {
      if (sending.current) return;
      const problem = sentenceProblem(sentences);
      if (problem) {
        setError(problem);
        return;
      }
      setError('');
      const toLogin = () => leave(autoPay ? routes.login : `${routes.login}?from=search`);
      if (!session.get()) {
        toLogin();
        return;
      }
      sending.current = true;
      mutate(
        {
          flightSentence: sentences.flight,
          staySentence: sentences.stay,
          experienceSentence: sentences.exp,
          // 목적지나 날짜를 찾지 못하면 실패로 끝내지 않고 검색 중 화면에서 묻는다. 자동 결제를 켰으면 서버가 묻지 않는다
          askBack: true,
          ...autoPay,
        },
        {
          onSuccess: (started) => void navigate(searchPaths.progress(started)),
          onError: (e) => {
            if (e instanceof ApiError && e.status === 401 && !session.get()) {
              toLogin();
              return;
            }
            if (e instanceof AccountChangedError) {
              setError(e.message);
              return;
            }
            setError(
              (autoPay && signatureRefused(e, SIGN_AGAIN)) ||
                apiErrorText(e, autoPay ? UNSURE : NOT_STARTED),
            );
          },
          onSettled: () => {
            sending.current = false;
          },
        },
      );
    },
    [leave, mutate, navigate],
  );

  /** 앞서 알린 실패를 지운다 */
  const clear = useCallback(() => setError(''), []);

  return { start, busy: isPending, error, clear };
}
