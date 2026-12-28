// 되묻기 질문의 답. 서버가 물은 것만 확인하고 보낸다. 묻지 않은 것은 비워 두면 서버가 문장에서 찾은 값을 쓴다.
import type { AnswerSearchBody, SearchQuestion } from '@/shared/api/queries/searches';

export type QuestionKind = SearchQuestion['kind'];

/** 화면에 적힌 답. 아직 답하지 않은 칸은 빈 문자열 */
export interface Answers {
  city: string;
  departure: string;
  returning: string;
  travelers: string;
}

/** 한 번에 검색할 수 있는 인원 (서버 SEARCH422_6 과 같다) */
export const TRAVELERS_MAX = 9;

/**
 * 처음 값. 날짜 선택지의 가는 날이 모두 같으면(가는 날은 알고 며칠인지만 묻는 경우) 그 날을 채워 둔다.
 * 비워 두면 돌아오는 날만 고른 답이 되어 서버가 받지 않는다
 */
export function firstAnswers(questions: readonly SearchQuestion[]): Answers {
  const dates = questions.find((q) => q.kind === 'DATES')?.choices ?? [];
  const days = new Set(dates.map((c) => c.departureDate ?? ''));
  return {
    city: '',
    departure: days.size === 1 ? [...days][0]! : '',
    returning: '',
    travelers: '',
  };
}

/** 보내기 전에 확인한다. 물은 것 가운데 틀린 답과 그 까닭. today 는 한국 날짜다 */
export function answerProblems(
  questions: readonly SearchQuestion[],
  a: Answers,
  today: string,
): Partial<Record<QuestionKind, string>> {
  const asked = new Set(questions.map((q) => q.kind));
  const problems: Partial<Record<QuestionKind, string>> = {};
  if (asked.has('DESTINATION') && !a.city) {
    problems.DESTINATION = '여행할 도시를 골라 주세요.';
  }
  if (asked.has('DATES')) {
    if (!a.departure) problems.DATES = '가는 날을 골라 주세요.';
    else if (a.departure < today) problems.DATES = '가는 날은 오늘보다 빠를 수 없습니다.';
    else if (a.returning && a.returning <= a.departure) {
      problems.DATES = '오는 날은 가는 날보다 늦어야 합니다.';
    }
  }
  if (asked.has('TRAVELERS') && a.travelers) {
    const n = Number(a.travelers);
    if (!Number.isInteger(n) || n < 1 || n > TRAVELERS_MAX) {
      problems.TRAVELERS = `인원은 1명부터 ${TRAVELERS_MAX}명까지 적을 수 있습니다.`;
    }
  }
  return problems;
}

/** 보낼 답. 물은 것 가운데 적은 값만 담는다 */
export function answerBody(questions: readonly SearchQuestion[], a: Answers): AnswerSearchBody {
  const asked = new Set(questions.map((q) => q.kind));
  return {
    ...(asked.has('DESTINATION') && { destinationCityCode: a.city }),
    ...(asked.has('DATES') && {
      departureDate: a.departure,
      ...(a.returning && { returnDate: a.returning }),
    }),
    ...(asked.has('TRAVELERS') && a.travelers && { travelers: Number(a.travelers) }),
  };
}
