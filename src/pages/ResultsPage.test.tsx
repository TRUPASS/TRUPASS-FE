import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { TEST_PRICE_NOTICE } from '@/features/search/progressText';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { versionOf, type SearchScenario } from '@/mocks/fixtures/search';
import { prompts } from '@/shared/lib/prompts';
import { signInMock } from '@/test/mockSession';
import { renderSearchApp, where } from '@/test/searchApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@/features/search/SearchGlobe', () => ({
  Globe: () => null,
  LiveSearchGlobe: () => null,
}));

afterEach(() => {
  for (const k of ['flight', 'stay', 'exp'] as const) prompts.put(k, '');
  server.events.removeAllListeners();
});

/** 로그인하고, 목 서버에 검색 하나를 만든다. ago 는 시작한 지 지난 시간(ms): 10초가 넘으면 끝난 검색이다 */
function searchStarted(ago: number, scenario?: SearchScenario) {
  const user = signInMock();
  return mockDb.createSearch({
    userId: user.userId,
    flightSentence: '12월 18일 인천에서 도쿄, 아침 출발. 성인 2명',
    staySentence: '미술관 근처 조용한 호텔 3박, 160만원 이내',
    experienceSentence: '미술관과 건축물 탐방',
    scenario,
    startedAt: Date.now() - ago,
  });
}

const PATH = '/results?searchId=1&versionNo=1';
const summary = () => screen.findByRole('region', { name: '선택한 조합' });
/** 항공권 줄들 (요청에 가까운 순) */
const rowsOf = () => [...document.querySelectorAll<HTMLElement>('article.fo')];
async function rowsReady() {
  await waitFor(() => expect(rowsOf()).toHaveLength(3));
  return rowsOf();
}
/** 조합 바꾸기(PUT)로 보낸 본문을 차례로 모은다 (응답은 목 서버가 준다) */
function spyChanges() {
  const sent: unknown[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === 'PUT' && request.url.includes('/combination')) {
      void request
        .clone()
        .json()
        .then((body: unknown) => sent.push(body));
    }
  });
  return sent;
}

describe('검색 결과 (API)', () => {
  it('요청 표는 검색 조건으로, [선택한 조합]은 서버 금액 그대로 채운다', async () => {
    searchStarted(60_000);
    renderSearchApp(PATH);

    const panel = await summary();
    expect(within(panel).getByText('대한항공 KE 703 / KE 704')).toBeInTheDocument();
    expect(within(panel).getByText('이코노미, 성인 2명 왕복')).toBeInTheDocument();
    expect(within(panel).getByText('596,400원')).toBeInTheDocument();
    expect(within(panel).getByText('우에노 스테이 인')).toBeInTheDocument();
    expect(within(panel).getByText('스탠다드 더블, 3박, 조식 불포함')).toBeInTheDocument();
    expect(within(panel).getByText('909,000원')).toBeInTheDocument();
    expect(within(panel).getByText('예산 1,600,000원 대비')).toBeInTheDocument();
    expect(within(panel).getByText('691,000원 여유')).toHaveClass('cok');

    const table = await screen.findByRole('table', { name: '적은 문장과 검색에 적용한 조건' });
    expect(
      within(table).getByText('12월 18일 인천에서 도쿄, 아침 출발. 성인 2명'),
    ).toBeInTheDocument();
    expect(within(table).getByText('서울(SEL)')).toBeInTheDocument();
    // 다섯 글자 라벨도 그대로 (이름 칸이 가장 긴 이름에 맞춰 넓어진다)
    expect(within(table).getByText('출발 시간대')).toBeInTheDocument();
    expect(within(table).getByText('오전 06:00–12:00')).toBeInTheDocument();
    expect(
      within(table).getByText('돌아오는 날을 적지 않아 숙박 일수(3박)로 정했습니다.'),
    ).toBeInTheDocument();
    expect(within(table).getByText('1,600,000원')).toBeInTheDocument();
    // 요금은 테스트 데이터라는 고정 안내
    expect(screen.getByText(TEST_PRICE_NOTICE)).toBeInTheDocument();
  });

  it('비워 두고 보낸 문장은 "적지 않았습니다"로 보인다', async () => {
    const user = signInMock();
    mockDb.createSearch({
      userId: user.userId,
      flightSentence: '12월 18일 인천에서 도쿄',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now() - 60_000,
    });
    renderSearchApp(PATH);

    const table = await screen.findByRole('table', { name: '적은 문장과 검색에 적용한 조건' });
    expect(within(table).getAllByText('적지 않았습니다')).toHaveLength(2);
  });

  it('항공권 1~3순위를 요청에 가까운 순서로 보이고, 처음에는 1순위 항공권과 그 항공권의 1순위 숙소가 골라져 있다', async () => {
    searchStarted(60_000);
    renderSearchApp(PATH);

    expect(
      await screen.findByRole('heading', { name: '항공권 3건을 찾았습니다' }),
    ).toBeInTheDocument();
    const radios = await screen.findAllByRole('radio', { name: /선택$/ });
    expect(
      radios.map((r) => r.getAttribute('aria-label') ?? r.closest('label')?.textContent),
    ).toEqual(['대한항공 KE 703 선택', '제주항공 7C 1102 선택', '대한항공 KE 2101 선택']);
    expect(radios[0]).toBeChecked();
    const [first, second] = rowsOf();
    expect(
      within(first!.querySelector<HTMLElement>('.fo-a')!).getByText('추천'),
    ).toBeInTheDocument();
    expect(within(first!).getByText('고른 숙소 우에노 스테이 인')).toBeInTheDocument();
    expect(
      within(second!.querySelector<HTMLElement>('.fo-a')!).getByText('최저가'),
    ).toBeInTheDocument();
    // "부터" 금액은 서버의 stayFromAmount 그대로
    expect(within(second!).getByText('추천 숙소 3곳, 254,800원부터')).toBeInTheDocument();
    // 펼치면 그 항공권의 숙소 1~3순위 (1순위가 골라져 있다)
    const stays = within(first!).getAllByRole('radio', { name: /우에노|시노바즈|닛포리/ });
    expect(stays.map((r) => r.closest('label')?.querySelector('.t-md')?.textContent)).toEqual([
      '우에노 스테이 인',
      '호텔 시노바즈 우에노',
      '닛포리 타운 호텔',
    ]);
    expect(stays[0]).toBeChecked();
    // 수정 요청 독과 태블릿 · 모바일의 아래 합계 바
    expect(document.querySelector('.dock')).not.toBeNull();
    expect(document.querySelector('.cta-bar')).toHaveTextContent('909,000원');
  });

  it('숙소를 고르면 조합 바꾸기를 보내고 [선택한 조합] · 합계 바를 서버 금액으로 바꾼다', async () => {
    searchStarted(60_000);
    const sent = spyChanges();
    renderSearchApp(PATH);
    const [first] = await rowsReady();

    await userEvent.click(within(first!).getByRole('radio', { name: /닛포리 타운 호텔/ }));

    const panel = await summary();
    expect(await within(panel).findByText('864,800원')).toBeInTheDocument();
    expect(within(panel).getByText('닛포리 타운 호텔')).toBeInTheDocument();
    expect(within(panel).getByText('735,200원 여유')).toHaveClass('cok');
    expect(document.querySelector('.cta-bar')).toHaveTextContent('864,800원');
    expect(sent).toEqual([{ flightOfferId: 101, stayOfferId: 203, addonIds: [] }]);
  });

  it('다른 항공권을 고르면 같은 숙소를 그대로 두고 고른 수하물도 이어서 고른다', async () => {
    searchStarted(60_000);
    const sent = spyChanges();
    renderSearchApp(PATH);
    const [first, second] = await rowsReady();

    await userEvent.click(within(first!).getByRole('checkbox', { name: /위탁 수하물 한 개 추가/ }));
    const panel = await summary();
    expect(await within(panel).findByText('953,000원')).toBeInTheDocument();

    await userEvent.click(within(second!).getByRole('radio', { name: '제주항공 7C 1102 선택' }));
    expect(await within(panel).findByText('780,400원')).toBeInTheDocument();
    expect(within(panel).getByText('제주항공 7C 1102 / 7C 1105')).toBeInTheDocument();
    expect(within(panel).getByText('위탁 수하물 추가')).toBeInTheDocument();
    expect(within(panel).getByText('우에노 스테이 인')).toBeInTheDocument();
    expect(sent.at(-1)).toEqual({ flightOfferId: 102, stayOfferId: 211, addonIds: [902] });
  });

  it('조식이 빠진 숙소를 고르면 조식 추가를 고를 수 있고, 고르면 [선택한 조합]에 조식 줄이 붙는다', async () => {
    searchStarted(60_000);
    renderSearchApp(PATH);
    const [first] = await rowsReady();

    await userEvent.click(within(first!).getByRole('checkbox', { name: /조식 추가/ }));

    const panel = await summary();
    expect(await within(panel).findByText('957,000원')).toBeInTheDocument();
    expect(within(panel).getByText('조식')).toBeInTheDocument();
    expect(within(panel).getByText('2인 3박')).toBeInTheDocument();
    // 조식이 포함된 숙소로 바꾸면 조식 추가는 사라지고 풀린다
    await userEvent.click(within(first!).getByRole('radio', { name: /호텔 시노바즈 우에노/ }));
    expect(await within(panel).findByText('1,018,200원')).toBeInTheDocument();
    expect(within(first!).queryByRole('checkbox', { name: /조식 추가/ })).not.toBeInTheDocument();
  });

  it('서버가 조합을 거절하면 마지막으로 저장된 조합으로 되돌리고 이유를 보인다', async () => {
    searchStarted(60_000);
    server.use(
      http.put('*/searches/:searchId/versions/:versionNo/combination', () =>
        HttpResponse.json(
          failure('COMBINATION400_2', '이 항공권과 함께 고를 수 없는 숙소입니다.'),
          {
            status: 400,
          },
        ),
      ),
    );
    renderSearchApp(PATH);
    const [first] = await rowsReady();
    const keep = within(first!).getByRole('radio', { name: /우에노 스테이 인/ });

    await userEvent.click(within(first!).getByRole('radio', { name: /닛포리 타운 호텔/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '이 항공권과 함께 고를 수 없는 숙소입니다.',
    );
    await waitFor(() => expect(keep).toBeChecked());
    expect(within(await summary()).getByText('909,000원')).toBeInTheDocument();
  });

  it('수정 요청을 보내면 새 버전으로 다시 검색해 그 버전의 검색 중 화면으로 간다', async () => {
    searchStarted(60_000);
    const router = renderSearchApp(PATH);
    await rowsReady();

    await userEvent.type(
      screen.getByRole('textbox', { name: '수정 요청' }),
      '숙소를 우에노역에서 걸어서 5분 안쪽으로',
    );
    await userEvent.click(screen.getByRole('button', { name: '다시 검색' }));

    await waitFor(() => expect(where(router)).toBe('/search/progress?searchId=1&versionNo=2'));
  });

  it('다시 찾은 결과(v2)는 바뀐 점 · 바뀐 조건 · 새로 찾은 숙소 · 검색 기록을 보인다', async () => {
    const v1 = searchStarted(120_000);
    mockDb.reviseSearch(v1.searchId, {
      revisionRequest: '숙소를 우에노역에서 걸어서 5분 안쪽으로',
      startedAt: Date.now() - 60_000,
    });
    renderSearchApp('/results?searchId=1&versionNo=2');

    expect(
      await screen.findByRole('heading', { name: '조건을 바꿔 다시 찾았습니다' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('수정 요청을 반영해 다시 검색했습니다.')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: '적은 문장과 검색에 적용한 조건' });
    expect(within(table).getByText('우에노역 도보 5분 이내')).toBeInTheDocument();
    expect(within(table).getByText('변경')).toBeInTheDocument();
    const [first] = await rowsReady();
    expect(within(first!).getAllByText('새로 찾음')).toHaveLength(2);
    const history = await screen.findByText('검색 기록');
    const panel = history.closest('section')!;
    expect(within(panel).getByText('숙소를 우에노역에서 걸어서 5분 안쪽으로')).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: '보기' })).toHaveAttribute(
      'href',
      '/results?searchId=1&versionNo=1',
    );
  });

  it('결과 목록이 아직 예전 모양(항공권마다 숙소가 없음)이면 깨지지 않고 불러오지 못했다고 알린다', async () => {
    searchStarted(60_000);
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/offers', () =>
        HttpResponse.json(
          ok({
            searchId: 1,
            versionNo: 1,
            status: 'COMPLETED',
            currency: 'KRW',
            notices: [],
            options: [],
            flights: [{ flightOfferId: 101, airlineName: '대한항공', priceAmount: 596400 }],
            stays: [],
          }),
        ),
      ),
    );
    renderSearchApp(PATH);

    expect(
      await screen.findByText('항공권 목록을 아직 이 화면에서 보여 줄 수 없습니다.'),
    ).toBeInTheDocument();
    // [선택한 조합]은 그대로 보인다
    expect(within(await summary()).getByText('909,000원')).toBeInTheDocument();
  });

  it('예산을 말하지 않았으면 예산 대비를 비교하지 않는다', async () => {
    searchStarted(60_000, 'noBudget');
    renderSearchApp(PATH);

    const panel = await summary();
    expect(within(panel).getByText('정하지 않음')).toBeInTheDocument();
    expect(within(panel).queryByText(/대비/)).not.toBeInTheDocument();
  });

  it('예산을 넘으면 넘은 만큼을 서버의 budgetGap 그대로 보여 준다', async () => {
    searchStarted(60_000, 'overBudget');
    renderSearchApp(PATH);

    const panel = await summary();
    expect(within(panel).getByText('예산 800,000원 대비')).toBeInTheDocument();
    expect(within(panel).getByText('109,000원 초과')).toHaveClass('cbad');
  });

  it('체험 조건이 없으면 "해당 조건 없음"을 보여 준다', async () => {
    const search = searchStarted(60_000);
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo', () => {
        const v = versionOf(search, Date.now());
        return HttpResponse.json(
          ok({ ...v, conditions: v.conditions.filter((c) => c.category !== 'EXPERIENCE') }),
        );
      }),
    );
    renderSearchApp(PATH);

    const table = await screen.findByRole('table', { name: '적은 문장과 검색에 적용한 조건' });
    expect(within(table).getByText('해당 조건 없음')).toBeInTheDocument();
  });

  it('조합이 아직 없고(COMBINATION404_1) 검색이 진행 중이면 검색 중 화면으로 보낸다', async () => {
    searchStarted(3000);
    const router = renderSearchApp(PATH);

    await waitFor(() => expect(where(router)).toBe('/search/progress?searchId=1&versionNo=1'));
  });

  it('조합이 아직 없고 검색이 실패했으면 새 검색으로 보내 실패 이유를 보인다', async () => {
    searchStarted(10_000, 'searchFailed');
    const router = renderSearchApp(PATH);

    await waitFor(() => expect(where(router)).toBe('/search'));
    expect(await screen.findByRole('alert')).toHaveTextContent('아직 지원하지 않는 도시입니다.');
  });

  it('쿼리가 없으면 예시 결과를 그대로 보여 준다', async () => {
    renderSearchApp('/results');
    expect(
      await screen.findByRole('heading', { name: '항공권 3건을 찾았습니다' }),
    ).toBeInTheDocument();
  });

  it('rev=2 는 searchId 가 있어도 예시 화면이다', async () => {
    renderSearchApp('/results?rev=2&searchId=1&versionNo=1');
    expect(
      await screen.findByRole('heading', { name: '조건을 바꿔 다시 찾았습니다' }),
    ).toBeInTheDocument();
  });
});
