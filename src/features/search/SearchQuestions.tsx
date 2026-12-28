import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { AnswerSearchBody, SearchQuestion } from '@/shared/api/queries/searches';
import { seoulDate } from '@/shared/lib/seoulDate';
import { Button } from '@/shared/ui/Button';
import { RadioTile } from '@/shared/ui/Check';
import { Field, Input } from '@/shared/ui/Field';
import { Note } from '@/shared/ui/Status';
import { shortDate } from './progressText';
import {
  answerBody,
  answerProblems,
  firstAnswers,
  TRAVELERS_MAX,
  type Answers,
  type QuestionKind,
} from './questionForm';

type Choice = SearchQuestion['choices'][number];

interface SearchQuestionsProps {
  questions: readonly SearchQuestion[];
  /** 답을 보내는 중 */
  busy: boolean;
  /** 서버가 답을 받지 않은 까닭 */
  error?: string;
  onAnswer: (body: AnswerSearchBody) => void;
}

/**
 * 부족한 조건 질문 (NEEDS_INPUT). 질문과 선택지의 글은 서버가 준 그대로 보인다.
 * 선택지는 추천일 뿐이라 날짜와 인원은 직접 적을 수도 있다. 목적지와 가는 날은 물었으면 꼭 답해야 하고,
 * 오는 날과 인원은 비워도 된다. 모두 모아 한 번에 보낸다.
 */
export function SearchQuestions({ questions, busy, error, onAnswer }: SearchQuestionsProps) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [answers, setAnswers] = useState<Answers>(() => firstAnswers(questions));
  const [problems, setProblems] = useState<Partial<Record<QuestionKind, string>>>({});
  const [today] = useState(() => seoulDate(Date.now()));

  const change = (kind: QuestionKind, next: Partial<Answers>) => {
    setAnswers((a) => ({ ...a, ...next }));
    setProblems((p) => ({ ...p, [kind]: undefined }));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found = answerProblems(questions, answers, today);
    setProblems(found);
    const first = questions.find((q) => found[q.kind]);
    if (first) {
      form.current
        ?.querySelector<HTMLElement>(
          `[data-q="${first.kind}"] input:not([type="radio"]), [data-q="${first.kind}"] input`,
        )
        ?.focus();
      return;
    }
    onAnswer(answerBody(questions, answers));
  };

  /** 질문마다 선택지를 고르면 바뀌는 값, 지금 고른 선택지인지, 직접 적는 칸 */
  const parts: Record<
    QuestionKind,
    { value: (c: Choice) => Partial<Answers>; sub?: (c: Choice) => string; own?: ReactNode }
  > = {
    DESTINATION: { value: (c) => ({ city: c.destinationCityCode ?? '' }) },
    DATES: {
      value: (c) => ({ departure: c.departureDate ?? '', returning: c.returnDate ?? '' }),
      sub: (c) =>
        [c.departureDate, c.returnDate].flatMap((d) => (d ? shortDate(d) : [])).join(' ~ '),
      own: (
        <div className="f2">
          <Field label="가는 날" htmlFor={`${id}-from`}>
            <Input
              id={`${id}-from`}
              type="date"
              min={today}
              value={answers.departure}
              aria-invalid={!!problems.DATES}
              onChange={(e) => change('DATES', { departure: e.target.value })}
            />
          </Field>
          <Field label="오는 날" htmlFor={`${id}-to`} opt="선택" hint="비우면 2박 3일로 찾습니다.">
            <Input
              id={`${id}-to`}
              type="date"
              min={answers.departure || today}
              value={answers.returning}
              hinted
              aria-invalid={!!problems.DATES}
              onChange={(e) => change('DATES', { returning: e.target.value })}
            />
          </Field>
        </div>
      ),
    },
    TRAVELERS: {
      value: (c) => ({ travelers: c.travelers == null ? '' : String(c.travelers) }),
      own: (
        <Field
          label="인원 직접 적기"
          htmlFor={`${id}-n`}
          opt="선택"
          hint={`${TRAVELERS_MAX}명까지 적을 수 있습니다. 비우면 1명으로 찾습니다.`}
        >
          <Input
            id={`${id}-n`}
            type="number"
            inputMode="numeric"
            min={1}
            max={TRAVELERS_MAX}
            value={answers.travelers}
            hinted
            aria-invalid={!!problems.TRAVELERS}
            onChange={(e) => change('TRAVELERS', { travelers: e.target.value })}
          />
        </Field>
      ),
    },
  };
  const picked = (value: Partial<Answers>) =>
    Object.entries(value).every(([k, v]) => v !== '' && answers[k as keyof Answers] === v);

  return (
    <form ref={form} className="srch-q" noValidate onSubmit={submit}>
      {questions.map((q) => {
        const { value, sub, own } = parts[q.kind];
        return (
          <section key={q.kind} className="pnl" data-q={q.kind}>
            <div className="pnl-b g12">
              <h2 className="t-h3">{q.text}</h2>
              <div
                className={q.kind === 'TRAVELERS' ? 'tiles' : 'tiles t3'}
                role="radiogroup"
                aria-label={q.text}
              >
                {q.choices.map((c) => (
                  <RadioTile
                    key={c.label}
                    name={`${id}-${q.kind}`}
                    checked={picked(value(c))}
                    onChange={() => change(q.kind, value(c))}
                  >
                    {c.label}
                    {sub && <span className="t-xs c3 num">{sub(c)}</span>}
                  </RadioTile>
                ))}
              </div>
              {own}
              {problems[q.kind] && (
                <p className="t-sm cbad" role="alert">
                  {problems[q.kind]}
                </p>
              )}
            </div>
          </section>
        );
      })}
      {error && (
        <div role="alert">
          <Note tone="y" icon="warning--alt">
            {error}
          </Note>
        </div>
      )}
      <Button kind="pri" size="lg" type="submit" disabled={busy}>
        {busy ? '보내는 중' : '이 조건으로 검색'}
      </Button>
    </form>
  );
}
