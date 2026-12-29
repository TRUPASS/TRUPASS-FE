import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { AppFooter } from '@/app/layout/AppFooter';
import { AppHeader } from '@/app/layout/AppHeader';
import { routes } from '@/app/routes';
import { AUTO_PAY_ID, AutoPaySwitch } from '@/features/autoPay/AutoPaySwitch';
import { AutoPaySignModal } from '@/features/autoPay/AutoPaySignModal';
import type { BlockGuide } from '@/features/autoPay/blocked';
import { autoPayPromise, useAutoPayChoice } from '@/features/autoPay/useAutoPayChoice';
import { useAutoPaySigning } from '@/features/autoPay/useAutoPaySigning';
import { readNotice } from '@/features/search/notice';
import { dateText, stampText } from '@/features/search/progressText';
import { searchApiOn, searchPaths, START_PARAM } from '@/features/search/searchRef';
import {
  SENTENCE_MAX,
  sentenceProblem,
  useStartSearch,
  type Sentences,
} from '@/features/search/useStartSearch';
import type { Mandate } from '@/shared/api/mandate';
import { useMyMandate } from '@/shared/api/queries/mandates';
import { useRecentSearches, type RecentSearch } from '@/shared/api/queries/searches';
import { useMember, useSignedInUser } from '@/shared/auth/member';
import { authMode } from '@/shared/auth/mode';
import { formatKrw } from '@/shared/lib/format';
import { examplePrompts } from '@/shared/sample/examples';
import { Ask, Chips, type AskHandle } from '@/shared/ui/Ask';
import { BrandSource } from '@/shared/ui/BrandMark';
import { SAMPLE_NOTE, SEARCH_SOURCES, SEARCH_SOURCES_NOTE } from '@/shared/ui/searchSources';
import { Note, Status } from '@/shared/ui/Status';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 세 칸에 지금 적힌 문장 */
function sentencesIn(asks: (AskHandle | null)[]): Sentences {
  const at = (i: number) => asks[i]?.value() ?? '';
  return { flight: at(0), stay: at(1), exp: at(2) };
}

/** 최근 검색 줄의 둘째 줄: 일정 · 인원 · 검색한 날. 문장 해석 전이라 모르는 값은 뺀다 */
function recentFacts(s: RecentSearch): string {
  const day = stampText(s.searchedAt)?.split(' ')[0];
  return [
    dateText(s.departureDate, s.returnDate),
    s.nights != null ? `${s.nights}박` : null,
    s.adultCount != null ? `성인 ${s.adultCount}명` : null,
    day ? `${day} 검색` : null,
  ]
    .filter((v): v is string => Boolean(v))
    .join(' · ');
}

/** 결제 권한 칸의 둘째 줄: 한도와 유효기간 */
const mandateFacts = (m: Mandate) =>
  `1회 ${formatKrw(m.perPaymentLimit)} · 월 ${formatKrw(m.monthlyLimit)} · ${m.validUntil.replaceAll('-', '.')}까지`;

/**
 * 결제 권한 칸. 로그인 없이 화면만 볼 때는 미등록으로 그린다.
 * 다시 확인하지 못했으면 받아 둔 값(등록됨 · 미등록)이 있어도 확인하지 못했다고 한다
 */
function MandateBox({ enabled }: { enabled: boolean }) {
  const mine = useMyMandate({ enabled });
  const failed = enabled && mine.isError;
  const mandate = !enabled ? null : failed ? undefined : mine.data;
  const head = (status: ReactNode) => (
    <div className="row jb g12">
      <h2 className="t-sm w6">결제 권한</h2>
      {status}
    </div>
  );
  if (mandate) {
    return (
      <div className="hb">
        {head(<Status tone="ok">등록됨</Status>)}
        <p className="t-sm c2 num">{mandateFacts(mandate)}</p>
        <p className="t-xs c3">이 한도와 허용 항목 안에서만 결제됩니다.</p>
      </div>
    );
  }
  if (mandate === undefined) {
    return (
      <div className="hb">
        {head(<Status>{failed ? '확인 못 함' : '확인 중'}</Status>)}
        <p className="t-sm c3">
          {failed
            ? '결제 권한을 확인하지 못했습니다. 잠시 후 다시 열어 주세요.'
            : '결제 권한을 확인하고 있습니다.'}
        </p>
      </div>
    );
  }
  return (
    <div className="hb">
      {head(<Status tone="warn">미등록</Status>)}
      <p className="t-sm c2">첫 결제 단계에서 한도와 허용 항목을 정하고 패스키로 서명합니다.</p>
      <Link className="t-sm lnk w5" to={routes.mandate}>
        지금 등록
      </Link>
    </div>
  );
}

/**
 * 새 검색. 로그인한 회원이 [새 검색]으로 들어오는 화면이다. 랜딩의 문장 세 개를 한 창에 모았다.
 * 엔터를 누르면 다음 칸으로, 마지막 칸에서는 검색을 시작한다.
 * - API 에 붙으면: POST /searches 를 보내고 받은 searchId · versionNo 로 검색 중 화면에 간다. 주소에 ?start=1 이 붙어 오면
 *   (로그인 직후 등) 적어 둔 문장으로 곧바로 보낸다. 검색이 실패 · 취소돼 돌아오면 그 안내를 보여 주고, 문장은 그대로 남아 있다.
 *   칸은 시안 문장으로 미리 채우지 않는다(적어 둔 문장만 다시 채운다). 항공 문장만 꼭 적어야 하고 숙소 · 체험은 비워도 된다.
 *   [결제 권한] 칸에는 지금 유효한 결제 권한의 한도와 유효기간이, 없으면 [지금 등록]이 보인다.
 *   [최근 검색] 칸에는 내 검색이 최근 것부터 줄로 보이고, 줄을 누르면 그 검색의 결과(진행 중이거나 답을 기다리면 검색 중) 화면을 다시 연다.
 *   [AI 자동 결제]는 서버가 연 회원에게만 보인다. 늘 꺼진 채로 시작하고, 주소로 시작한 검색(?start=1)에는 켜지 않는다.
 * - 로그인 없이 화면만 볼 때(off): 시안 문장을 채워 보여 주고, 예시 검색 중 화면으로 간다.
 */
export function SearchPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { nick } = useMember();
  const userId = useSignedInUser()?.userId;
  const asks = useRef<(AskHandle | null)[]>([]);
  // 예시 문구와 칩은 이번에 고른 벌을 쓴다 (랜딩과 같은 벌)
  const asked = examplePrompts();
  const last = asked.length - 1;
  const { start, busy: sending, error, clear } = useStartSearch();
  const autoPay = useAutoPayChoice();
  const signing = useAutoPaySigning(autoPay.on ? userId : undefined, start);
  const busy = sending || signing.preparing;
  // 검색 중 화면에서 실패 · 취소로 돌아왔을 때의 안내. 다시 검색하면 지운다
  const [notice, setNotice] = useState(() => readNotice(location.state));
  // 최근 검색은 로그인한 회원에게만 있다
  const signedIn = userId !== undefined;
  const recentOn = searchApiOn && signedIn;
  const recent = useRecentSearches({ enabled: recentOn });
  const recents = recent.data ?? [];

  const submit = () => {
    if (!searchApiOn) {
      void navigate(routes.searching);
      return;
    }
    setNotice(null);
    const sentences = sentencesIn(asks.current);
    // 항공 문장이 비었으면 그 칸으로 커서를 옮긴다 (안내 문구는 start 가 보인다)
    if (!sentences.flight) asks.current[0]?.focus();
    // 자동 결제를 켠 채로 시작할 수 없으면 끄고 검색하지 않는다. 까닭을 보여 주고 사용자가 정하게 한다
    if (autoPay.on && !autoPay.request && !sentenceProblem(sentences)) {
      autoPay.hold();
      document.getElementById(AUTO_PAY_ID)?.focus();
      return;
    }
    autoPay.clear();
    signing.clear();
    clear();
    // 자동 결제를 켰으면 서명한 뒤에 시작한다. 문장에 문제가 있으면 start 가 까닭만 보이고 보내지 않는다
    if (autoPay.request && !sentenceProblem(sentences)) {
      void signing.prepare(sentences, autoPay.request);
    } else start(sentences);
  };

  const auto = searchApiOn && new URLSearchParams(location.search).get(START_PARAM) === '1';
  const autoRan = useRef(false);
  useEffect(() => {
    if (!auto || autoRan.current) return;
    autoRan.current = true;
    // 새로고침하거나 뒤로 가서 다시 열어도 또 보내지 않게 주소에서 지운다
    void navigate(routes.search, { replace: true });
    start(sentencesIn(asks.current));
  }, [auto, navigate, start]);

  const fail = (text: string, link?: BlockGuide['link']) => ({
    tone: 'fail' as const,
    text,
    link,
  });
  const messages: { tone: string; text: string; link?: BlockGuide['link'] }[] = [
    autoPay.problem
      ? fail(autoPay.problem)
      : signing.problem
        ? fail(signing.problem.text, signing.problem.link)
        : error
          ? fail(error)
          : notice,
    autoPay.closed
      ? fail(
          '지금은 자동 결제를 켤 수 없어 스위치를 껐습니다. 자동 결제 없이 검색하려면 다시 검색해 주세요.',
        )
      : null,
  ].filter((m) => m !== null);

  return (
    <>
      <title>새 검색 | Trupass</title>
      <AppHeader on="새 검색" wide />
      <main className="home">
        <section className="home-win">
          <div className="lyr" />
          <div className="home-in">
            <div className="home-hd">
              <h1 className="home-h">{`어디로 떠나볼까요, ${nick}님`}</h1>
              <p className="home-p">
                문장 세 개를 적고 엔터를 누르면 항공권 · 숙소 · 여행 장소를 한 번에 찾습니다.
              </p>
            </div>
            <div className="home-f">
              {asked.map((p, i) => (
                <div key={p.k} className="home-r">
                  <span className="home-l">
                    <b className="num">{pad2(i + 1)}</b>
                    {p.l}
                  </span>
                  <Ask
                    ref={(handle) => {
                      asks.current[i] = handle;
                    }}
                    prompt={p}
                    filled={!searchApiOn}
                    last={i === last}
                    required={searchApiOn && p.k === 'flight'}
                    maxLength={searchApiOn ? SENTENCE_MAX : undefined}
                    busy={i === last && busy}
                    onSubmit={() => (i < last ? asks.current[i + 1]?.focus() : submit())}
                  />
                </div>
              ))}
            </div>
            <p className="vh" role="status">
              {signing.preparing
                ? '서명할 내용을 확인하고 있습니다.'
                : busy
                  ? '검색을 시작하고 있습니다.'
                  : ''}
            </p>
            {autoPay.on && (
              <p className="home-p w6" role="status">
                {autoPayPromise(autoPay.waitMinutes)}
              </p>
            )}
            {messages.map((message) => (
              <div
                key={message.text}
                className="home-m"
                role={message.tone === 'fail' ? 'alert' : 'status'}
              >
                <Note
                  tone={message.tone === 'fail' ? 'y' : 'b'}
                  icon={message.tone === 'fail' ? 'warning--alt' : 'information'}
                >
                  {message.text}
                  {message.link && (
                    <>
                      {' '}
                      <Link className="lnk w5" to={message.link.to} state={message.link.state}>
                        {message.link.label}
                      </Link>
                    </>
                  )}
                </Note>
              </div>
            ))}
            <div className="home-e">
              <span className="t-sm fn">예시</span>
              <Chips
                examples={asked[last]!.egs}
                onPick={(text) => asks.current[last]?.fill(text)}
              />
            </div>
            <AutoPaySwitch auto={autoPay} busy={busy} />
          </div>
        </section>
        <section className="home-b">
          <MandateBox enabled={searchApiOn && signedIn} />
          <div className="hb">
            <h2 className="t-sm w6">최근 검색</h2>
            {recents.length > 0 ? (
              <ul className="hb-ls">
                {recents.map((s) => {
                  const running = s.status === 'IN_PROGRESS';
                  const asking = s.status === 'NEEDS_INPUT';
                  return (
                    <li key={s.searchId}>
                      <Link
                        className="hb-it"
                        to={running || asking ? searchPaths.progress(s) : searchPaths.results(s)}
                      >
                        <span className="hb-hd">
                          <span className="hb-tx t-sm w5">
                            {s.destinationText || s.flightSentence}
                          </span>
                          {running && <Status tone="run">검색 중</Status>}
                          {asking && <Status tone="warn">답변 필요</Status>}
                        </span>
                        <span className="hb-tx t-xs c3 num">{recentFacts(s)}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="t-sm c3">
                {/* 빈 목록 문구는 받은 목록이 비었을 때만 쓴다 (로그인 없이 화면만 볼 때는 디자인 그대로).
                    다시 받다가 실패하면 받아 둔 빈 목록이 있어도 실패를 알린다 */}
                {recent.isError
                  ? '최근 검색을 불러오지 못했습니다. 잠시 후 다시 열어 주세요.'
                  : recent.data || !recentOn
                    ? '아직 검색 내역이 없습니다. 검색한 조건은 여기에 남아 다시 불러올 수 있습니다.'
                    : '최근 검색을 불러오고 있습니다.'}
              </p>
            )}
          </div>
          <div className="hb">
            <h2 className="t-sm w6">검색 출처</h2>
            <div className="srcs">
              {SEARCH_SOURCES.map((k) => (
                <BrandSource key={k} name={k} />
              ))}
            </div>
            <p className="t-xs c3">
              {authMode === 'off'
                ? SAMPLE_NOTE
                : `${SEARCH_SOURCES_NOTE} 장소와 후기는 Google 지도와 웹 검색 결과를 함께 조회합니다.`}
            </p>
          </div>
        </section>
      </main>
      <AppFooter wide />
      {signing.review && (
        <AutoPaySignModal
          review={signing.review}
          travelers={autoPay.travelers.data?.travelers ?? []}
          onSign={() => void signing.sign()}
          onClose={signing.close}
        />
      )}
    </>
  );
}
