import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { TEST_PRICE_NOTICE } from '@/features/search/progressText';
import { mockDb } from '@/mocks/db';
import { failure, ok } from '@/mocks/fixtures/auth';
import { DESTINATION, offersOf, versionOf, type SearchScenario } from '@/mocks/fixtures/search';
import type { DestinationInfo } from '@/shared/api/queries/searches';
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
    expect(within(table).getByText('인천, 김포 → 도쿄 (나리타, 하네다)')).toBeInTheDocument();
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
    // 한 번 누르면 조합 바꾸기도 한 번씩만 보낸다 (다 보낸 뒤에 센다)
    await waitFor(() => expect(panel).not.toHaveAttribute('aria-busy'));
    expect(sent).toEqual([
      { flightOfferId: 101, stayOfferId: 201, addonIds: [901] },
      { flightOfferId: 102, stayOfferId: 211, addonIds: [902] },
    ]);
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

describe('검색 결과: 여행 정보', () => {
  /** 검색 조건 응답의 destinationInfo 만 바꾼다 */
  function withInfo(info: Partial<DestinationInfo> | null) {
    const search = searchStarted(60_000);
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo', () =>
        HttpResponse.json(
          ok({
            ...versionOf(search, Date.now()),
            destinationInfo: info ? { ...DESTINATION, ...info } : null,
          }),
        ),
      ),
    );
    renderSearchApp(PATH);
  }
  const badges = () => screen.findByRole('list', { name: '일본 여행 정보' });

  it('제목 아래에 여행경보 · 무비자 표식과 외교부 출처 줄을 둔다', async () => {
    withInfo({});

    const list = await badges();
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText('여행경보 일부 지역 3단계 출국권고')).toBeInTheDocument();
    expect(within(list).getByText('무비자 90일')).toHaveClass('tag', 'g');
    const link = screen.getByRole('link', { name: '외교부 해외안전여행' });
    expect(link).toHaveAttribute('href', 'https://www.0404.go.kr/');
    expect(link.closest('p')).toHaveTextContent(
      '출처: 외교부 해외안전여행 · 2026.11.28 10:30 기준',
    );
  });

  it.each([
    ['INFO', 'tag b'],
    ['CAUTION', 'tag y'],
    ['DANGER', 'tag r'],
  ] as const)('경보 색은 %s 이면 %s 이다', async (tone, cls) => {
    withInfo({ advisoryTone: tone });

    const list = await badges();
    expect(within(list).getByText('여행경보 일부 지역 3단계 출국권고').className).toContain(cls);
  });

  it('비자가 필요하면 무채색 표식이다', async () => {
    withInfo({ visaFreeDays: null, visaLabel: '비자 필요' });

    const list = await badges();
    const visa = within(list).getByText('비자 필요');
    expect(visa).toHaveClass('tag');
    expect(visa).not.toHaveClass('g');
  });

  it('값이 없는 표식만 숨긴다', async () => {
    withInfo({ advisoryLevel: null, advisoryLabel: null, advisoryTone: null });

    const list = await badges();
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(within(list).getByText('무비자 90일')).toBeInTheDocument();
    expect(within(list).queryByText('여행경보 일부 지역 3단계 출국권고')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '외교부 해외안전여행' })).toBeInTheDocument();
  });

  it('경보 · 비자 문구가 둘 다 없으면 빈 표식과 출처 줄을 그리지 않는다', async () => {
    withInfo({
      advisoryLevel: null,
      advisoryLabel: null,
      advisoryTone: null,
      visaFreeDays: null,
      visaLabel: null,
    });

    await screen.findByRole('table', { name: '적은 문장과 검색에 적용한 조건' });
    expect(screen.queryByRole('list', { name: '일본 여행 정보' })).not.toBeInTheDocument();
    expect(screen.queryByText('외교부 해외안전여행')).not.toBeInTheDocument();
  });

  it('조회 시각을 읽지 못하면 출처 줄에 시각을 붙이지 않는다', async () => {
    withInfo({ checkedAt: 'not-a-date' });

    await badges();
    const source = screen.getByRole('link', { name: '외교부 해외안전여행' }).closest('p');
    expect(source).toHaveTextContent(/^출처: 외교부 해외안전여행$/);
  });

  it('여행 정보가 없으면 표식과 출처 줄을 보이지 않는다', async () => {
    withInfo(null);

    await screen.findByRole('table', { name: '적은 문장과 검색에 적용한 조건' });
    expect(screen.queryByRole('list', { name: '일본 여행 정보' })).not.toBeInTheDocument();
    expect(screen.queryByText('외교부 해외안전여행')).not.toBeInTheDocument();
  });
});

describe('검색 결과: 더 본 항공권 · 숙소', () => {
  /** 펼친 자리에 지금 보이는 숙소 이름들 */
  const stayNames = (row: HTMLElement) =>
    [...row.querySelectorAll('.stays .sc .t-md')].map((n) => n.textContent);

  it('표 아래 [항공권 N건 더보기]로 더 본 항공권을 같은 표에 이어 펼치고, [접기]로 다시 접는다', async () => {
    searchStarted(60_000, 'moreOffers');
    renderSearchApp(PATH);
    await rowsReady();

    const toggle = screen.getByRole('button', { name: '항공권 3건 더보기' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // 펼칠 곳은 항공권 고르기 목록
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).toHaveAttribute(
      'aria-label',
      '항공권 고르기',
    );
    // 찾은 건수는 추천한 항공권 그대로
    expect(screen.getByRole('heading', { name: '항공권 3건을 찾았습니다' })).toBeInTheDocument();

    await userEvent.click(toggle);
    expect(rowsOf()).toHaveLength(6);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAccessibleName('접기');
    expect(toggle).toHaveFocus();
    const extra = rowsOf().slice(3);
    expect(extra.map((r) => r.querySelector('.fo-a .t-h3')?.textContent)).toEqual([
      '아시아나항공',
      '파라타항공',
      '대한항공',
    ]);
    // 더 본 항공권에는 표식(추천 · 최저가)이 없다
    for (const r of extra) expect(r.querySelector('.fo-a .tag')).toBeNull();
    expect(rowsOf()[0]!.querySelector('.fo-a .tag')).toHaveTextContent('추천');

    await userEvent.click(toggle);
    expect(rowsOf()).toHaveLength(3);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAccessibleName('항공권 3건 더보기');
    expect(toggle).toHaveFocus();
  });

  it('더 본 항공권도 같은 방법으로 고른다', async () => {
    searchStarted(60_000, 'moreOffers');
    const sent = spyChanges();
    renderSearchApp(PATH);
    await rowsReady();

    await userEvent.click(screen.getByRole('button', { name: '항공권 3건 더보기' }));
    await userEvent.click(screen.getByRole('radio', { name: '아시아나항공 OZ 104 선택' }));

    const panel = await summary();
    expect(await within(panel).findByText('937,200원')).toBeInTheDocument();
    expect(within(panel).getByText('아시아나항공 OZ 104 / OZ 107')).toBeInTheDocument();
    expect(within(panel).getByText('우에노 스테이 인')).toBeInTheDocument();
    // 라디오를 한 번 누르면 조합 바꾸기도 한 번만 보낸다 (다 보낸 뒤에 센다)
    await waitFor(() => expect(panel).not.toHaveAttribute('aria-busy'));
    expect(sent).toEqual([{ flightOfferId: 104, stayOfferId: 231, addonIds: [] }]);
  });

  it('더 본 항공권을 고른 채로 다시 열면 더 본 항공권을 펼쳐 둔다', async () => {
    const search = searchStarted(60_000, 'moreOffers');
    mockDb.updateSearch(search.searchId, search.versionNo, {
      selection: { flightOfferId: 105, stayOfferId: 241, addonIds: [] },
      selectedAt: Date.now(),
    });
    renderSearchApp(PATH);

    const toggle = await screen.findByRole('button', { name: '접기' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(rowsOf()).toHaveLength(6);
    expect(screen.getByRole('radio', { name: '파라타항공 WE 213 선택' })).toBeChecked();
  });

  it('펼친 자리의 [다음 숙소 · 이전 숙소]로 더 본 숙소를 3곳씩 넘겨 보고, 넘겨 본 숙소도 고른다', async () => {
    searchStarted(60_000, 'moreOffers');
    const sent = spyChanges();
    renderSearchApp(PATH);
    const [first, , third] = await rowsReady();

    const nav = within(first!).getByRole('group', { name: '숙소 넘겨 보기' });
    const prev = within(nav).getByRole('button', { name: '이전 숙소' });
    const next = within(nav).getByRole('button', { name: '다음 숙소' });
    expect(nav).toHaveTextContent('1–3 / 7');
    expect(prev).toHaveAttribute('aria-disabled', 'true');
    expect(next).not.toHaveAttribute('aria-disabled');
    expect(next).toHaveAttribute('aria-controls', first!.querySelector('.stays')!.id);
    expect(stayNames(first!)).toEqual([
      '우에노 스테이 인',
      '호텔 시노바즈 우에노',
      '닛포리 타운 호텔',
    ]);

    await userEvent.click(next);
    expect(nav).toHaveTextContent('4–6 / 7');
    expect(stayNames(first!)).toEqual([
      '이케노하타 호텔',
      '오카치마치 시티 호텔',
      '시타마치 아트 호텔',
    ]);
    expect(prev).not.toHaveAttribute('aria-disabled');
    expect(next).not.toHaveAttribute('aria-disabled');

    await userEvent.click(next);
    expect(nav).toHaveTextContent('7 / 7');
    expect(stayNames(first!)).toEqual(['뮤지엄 파크 인']);
    expect(next).toHaveAttribute('aria-disabled', 'true');
    // 끝에서 더 눌러도 그대로다
    await userEvent.click(next);
    expect(nav).toHaveTextContent('7 / 7');

    await userEvent.click(prev);
    expect(nav).toHaveTextContent('4–6 / 7');
    await userEvent.click(within(first!).getByRole('radio', { name: /이케노하타 호텔/ }));

    const panel = await summary();
    expect(await within(panel).findByText('1,065,000원')).toBeInTheDocument();
    expect(within(panel).getByText('이케노하타 호텔')).toBeInTheDocument();
    expect(within(first!).getByText('고른 숙소 이케노하타 호텔')).toBeInTheDocument();
    expect(within(first!).getByRole('radio', { name: /이케노하타 호텔/ })).toBeChecked();
    expect(nav).toHaveTextContent('4–6 / 7');
    expect(sent).toEqual([{ flightOfferId: 101, stayOfferId: 206, addonIds: [] }]);
    // 더 본 숙소가 없는 항공권은 넘기기도 없다
    expect(third!.querySelector('.stays-nav')).toBeNull();
    expect(stayNames(third!)).toHaveLength(3);
  });

  it('숙소를 넘겨 둔 채로 그 항공권을 고르면 고른 숙소가 있는 묶음으로 돌아온다', async () => {
    searchStarted(60_000, 'moreOffers');
    renderSearchApp(PATH);
    const [, second] = await rowsReady();

    const nav = within(second!).getByRole('group', { name: '숙소 넘겨 보기' });
    await userEvent.click(within(nav).getByRole('button', { name: '다음 숙소' }));
    expect(nav).toHaveTextContent('4–6 / 6');

    // 1순위 항공권에서 고른 우에노 스테이 인을 그대로 두는데, 이 항공권에서는 첫 묶음(1순위)에 있다
    await userEvent.click(within(second!).getByRole('radio', { name: '제주항공 7C 1102 선택' }));
    await waitFor(() => expect(nav).toHaveTextContent('1–3 / 6'));
    expect(stayNames(second!)).toContain('우에노 스테이 인');
    expect(within(second!).getByRole('radio', { name: /우에노 스테이 인/ })).toBeChecked();
    // 저장이 끝난 뒤에 끝낸다 (보내는 중에 끝나면 늦게 온 저장이 다음 테스트의 검색에 쓰인다)
    const panel = await summary();
    expect(await within(panel).findByText('제주항공 7C 1102 / 7C 1105')).toBeInTheDocument();
    await waitFor(() => expect(panel).not.toHaveAttribute('aria-busy'));
  });

  it('다시 찾은 결과(v2)에서 새로 찾음 · 변경 표시는 추천 자리에만 있고 더 본 항공권 · 숙소에는 없다', async () => {
    const search = searchStarted(60_000, 'moreOffers');
    mockDb.reviseSearch(search.searchId, {
      revisionRequest: '숙소를 우에노역에서 걸어서 5분 안쪽으로',
      startedAt: Date.now() - 60_000,
    });
    renderSearchApp('/results?searchId=1&versionNo=2');
    const [first] = await rowsReady();

    expect(within(first!).getAllByText('새로 찾음')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: '항공권 3건 더보기' }));
    const extra = rowsOf().slice(3);
    expect(extra).toHaveLength(3);
    for (const r of extra) {
      expect(within(r).queryByText('새로 찾음')).not.toBeInTheDocument();
      expect(within(r).queryByText('변경')).not.toBeInTheDocument();
    }
    await userEvent.click(
      within(within(first!).getByRole('group', { name: '숙소 넘겨 보기' })).getByRole('button', {
        name: '다음 숙소',
      }),
    );
    expect(within(first!).queryByText('새로 찾음')).not.toBeInTheDocument();
  });

  it('더 본 항공권 · 숙소가 없으면 [더보기] · 숙소 넘기기가 없고 표는 예전 그대로다', async () => {
    searchStarted(60_000);
    renderSearchApp(PATH);
    const rows = await rowsReady();

    expect(screen.queryByRole('button', { name: /더보기|접기/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '숙소 넘겨 보기' })).not.toBeInTheDocument();
    expect(document.querySelector('.fo-more, .stays-nav, .stays-gap')).toBeNull();
    expect(document.querySelector('.fos')).not.toHaveAttribute('id');
    for (const r of rows) {
      expect(stayNames(r)).toHaveLength(3);
      expect(r.querySelector('.stays')).not.toHaveAttribute('id');
    }
  });

  it('모르는 요금 조회처가 와도 받은 이름을 그대로 보여 준다', async () => {
    const search = searchStarted(60_000);
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/offers', () => {
        const offers = offersOf(search, Date.now());
        const [best, ...rest] = offers.flights;
        const [stay, ...stays] = best!.stays;
        return HttpResponse.json(
          ok({
            ...offers,
            flights: [
              { ...best!, source: 'Amadeus', stays: [{ ...stay!, source: 'Hotelbeds' }, ...stays] },
              ...rest,
            ],
          }),
        );
      }),
    );
    renderSearchApp(PATH);
    const [first, second] = await rowsReady();
    expect(within(first!).getByText('Amadeus')).toBeInTheDocument();
    expect(within(first!).getByText('Hotelbeds')).toBeInTheDocument();
    expect(within(second!).getByText('Duffel')).toBeInTheDocument();
  });

  it('더 본 목록에 깨진 항목이 섞여 와도 추천 결과는 그대로 보이고, 쓸 수 있는 더 본 항공권 · 숙소만 보인다', async () => {
    const search = searchStarted(60_000, 'moreOffers');
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/offers', () => {
        const offers = offersOf(search, Date.now());
        const [best, ...rest] = offers.flights;
        const [m1, m2, m3] = offers.moreFlights ?? [];
        // 계약과 다른 응답을 흉내 낸다: null 이나 고를 id · 금액 · 목록이 빠진 항목,
        // 화면이 펼치기 전에 바꿔 두며 읽는 값(좌석 등급 · 출발 시각 · 추가 선택)이 깨진 항목
        return HttpResponse.json(
          ok({
            ...offers,
            flights: [
              {
                ...best!,
                moreStays: [
                  null,
                  ...(best!.moreStays ?? []),
                  { stayOfferId: 999 },
                  { ...best!.moreStays![0]!, stayOfferId: 997, addons: [null] },
                ],
              },
              ...rest,
            ],
            moreFlights: [
              null,
              { flightOfferId: 998, stays: null },
              ...(offers.moreFlights ?? []),
              { ...m1!, flightOfferId: 996, cabinClass: null },
              { ...m2!, flightOfferId: 995, addons: [null] },
              { ...m3!, flightOfferId: 994, outbound: {} },
            ],
          }),
        );
      }),
    );
    renderSearchApp(PATH);
    const [first] = await rowsReady();

    expect(stayNames(first!)).toHaveLength(3);
    expect(within(first!).getByRole('group', { name: '숙소 넘겨 보기' })).toHaveTextContent(
      '1–3 / 7',
    );
    await userEvent.click(screen.getByRole('button', { name: '항공권 3건 더보기' }));
    expect(rowsOf()).toHaveLength(6);
  });
});

describe('검색 결과: 취향 반영 탭', () => {
  const tab = (name: string) => screen.findByRole('tab', { name });
  const openTaste = async () => userEvent.click(await tab('취향 반영'));
  const cards = () => screen.getByRole('radiogroup', { name: '취향 반영 조합 고르기' });

  it('기본 추천을 먼저 열고, 탭만 바꾸면 고른 조합은 바뀌지 않는다', async () => {
    searchStarted(60_000);
    const sent = spyChanges();
    renderSearchApp(PATH);

    expect(await tab('기본 추천')).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('radiogroup', { name: /취향 반영/ })).not.toBeInTheDocument();
    await openTaste();

    expect(await tab('취향 반영')).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('radiogroup', { name: '항공권 고르기' })).not.toBeInTheDocument();
    expect(
      within(cards())
        .getAllByRole('radio')
        .map((r) => (r as HTMLInputElement).checked),
    ).toEqual([false, false, false]);
    expect(await summary()).toHaveTextContent('909,000원');
    expect(sent).toEqual([]);
    // 화살표로도 옮긴다
    await userEvent.keyboard('{ArrowLeft}');
    expect(await tab('기본 추천')).toHaveFocus();
    expect(await tab('기본 추천')).toHaveAttribute('aria-selected', 'true');
  });

  it('조합마다 AI 가 쓴 글과 서버의 금액 · 시각을 보인다', async () => {
    searchStarted(60_000);
    renderSearchApp(PATH);
    await openTaste();

    expect(screen.getByText(/미술관과 조용한 휴식을 즐길 수 있는/)).toBeInTheDocument();
    const first = within(cards())
      .getByRole('radio', { name: '미술관 산책과 온천' })
      .closest('article')!;
    expect(first).toHaveTextContent('온천이 있는 숙소에서 조용히 쉴 수 있습니다.');
    expect(first).toHaveTextContent('09:10');
    expect(first).toHaveTextContent('유시마 온천 호텔');
    expect(first).toHaveTextContent('12.18 (금) ~ 12.21 (월), 3박');
    expect(first).toHaveTextContent('952,400원');
    expect(first).toHaveTextContent('예산 대비 647,600원 여유');
  });

  it('조합을 고르면 항공권과 숙소를 보내고, 항공권 목록에 없는 숙소도 기본 추천 탭의 고른 숙소로 보인다', async () => {
    searchStarted(60_000);
    const sent = spyChanges();
    renderSearchApp(PATH);
    await openTaste();
    await userEvent.click(within(cards()).getByRole('radio', { name: '미술관 산책과 온천' }));

    const panel = await summary();
    await waitFor(() => expect(within(panel).getByText('952,400원')).toBeInTheDocument());
    expect(sent).toEqual([{ flightOfferId: 101, stayOfferId: 301, addonIds: [] }]);
    expect(within(cards()).getByRole('radio', { name: '미술관 산책과 온천' })).toBeChecked();
    await userEvent.click(await tab('기본 추천'));
    expect(within(rowsOf()[0]!).getByText('고른 숙소 유시마 온천 호텔')).toBeInTheDocument();
  });

  it('이미 고른 조합은 이름표나 빈 자리를 눌러도 다시 보내지 않는다 (추가 선택이 풀리지 않는다)', async () => {
    const search = searchStarted(60_000);
    mockDb.updateSearch(search.searchId, search.versionNo, {
      selection: { flightOfferId: 101, stayOfferId: 301, addonIds: [] },
    });
    const sent = spyChanges();
    renderSearchApp(PATH);
    await openTaste();
    const chosen = within(cards()).getByRole('radio', { name: '미술관 산책과 온천' });
    expect(chosen).toBeChecked();
    // 고른 뒤 기본 추천 탭에서 수하물을 켠다
    await userEvent.click(await tab('기본 추천'));
    await userEvent.click(within(rowsOf()[0]!).getAllByRole('checkbox')[0]!);
    // 보내는 중에 누른 것은 저장이 끝난 뒤에 이어 보내므로, 누르기 전과 뒤에 저장이 끝나기를 기다린다
    const panel = await summary();
    const saved = () => waitFor(() => expect(panel).not.toHaveAttribute('aria-busy'));
    await waitFor(() => expect(sent).toHaveLength(1));
    await saved();
    await openTaste();
    const again = within(cards()).getByRole('radio', { name: '미술관 산책과 온천' });
    await userEvent.click(again);
    await userEvent.click(again.closest('article')!);
    await saved();
    expect(sent).toHaveLength(1);
    await userEvent.click(await tab('기본 추천'));
    expect(within(rowsOf()[0]!).getAllByRole('checkbox')[0]!).toBeChecked();
  });

  it('예산을 말하지 않았으면 예산 대비를 적지 않는다', async () => {
    searchStarted(60_000, 'noBudget');
    renderSearchApp(PATH);
    await openTaste();
    expect(within(cards()).queryByText(/예산 대비/)).not.toBeInTheDocument();
  });

  it('만들지 못했으면(FAILED) 알리고 기본 추천은 그대로 쓸 수 있다', async () => {
    searchStarted(60_000, 'aiFailed');
    renderSearchApp(PATH);
    await openTaste();
    expect(screen.getByText(/AI 추천을 만들지 못했습니다/)).toBeInTheDocument();
    await userEvent.click(await tab('기본 추천'));
    expect(screen.getByRole('radiogroup', { name: '항공권 고르기' })).toBeInTheDocument();
  });

  it('취향을 모르면(NO_TASTE) 무엇을 적으면 되는지 알린다', async () => {
    const user = signInMock();
    mockDb.createSearch({
      userId: user.userId,
      flightSentence: '12월 18일 인천에서 도쿄',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now() - 60_000,
    });
    renderSearchApp(PATH);
    await openTaste();
    expect(
      screen.getByText(/회원 정보에서 여행\s*관심사를 고르고 다시 검색하면/),
    ).toBeInTheDocument();
  });

  it('aiPicks 가 없으면 탭 없이 항공권 표만 두고, 깨진 조합 · 항공권을 찾지 못한 조합은 뺀다', async () => {
    const search = searchStarted(60_000);
    const offers = offersOf(search, Date.now());
    const [a, b] = offers.aiPicks!.combinations;
    let aiPicks: unknown = undefined;
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/offers', () =>
        HttpResponse.json(ok({ ...offers, aiPicks })),
      ),
    );
    renderSearchApp(PATH);
    await rowsReady();
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    cleanup();

    aiPicks = {
      ...offers.aiPicks,
      combinations: [
        null,
        { ...a!, stay: {} },
        { ...a!, flightOfferId: 9999 },
        // 글이 아닌 값이 와도 멈추지 않고 없는 것으로 본다
        { ...b!, title: 123, reason: {} },
      ],
      summary: {},
    };
    renderSearchApp(PATH);
    await openTaste();
    // 제목이 없으면 항공사와 숙소 이름을 쓴다
    expect(within(cards()).getAllByRole('radio')).toHaveLength(1);
    expect(
      within(cards()).getByRole('radio', { name: '제주항공 · 호텔 시노바즈 우에노' }),
    ).toBeInTheDocument();
  });
});

describe('검색 결과: 날짜를 바꾼 대안', () => {
  const NOTICE =
    '요청한 날짜에는 예산 안 조합이 없습니다. 날짜를 조정하면 예산에 맞출 수 있습니다.';
  const alternatives = () => screen.findByRole('radiogroup', { name: '날짜를 바꾼 조합 고르기' });

  it('항공권 표 다음에 서버 문구와 대안을 차례로 두고, 바뀐 날짜를 함께 적는다', async () => {
    searchStarted(60_000, 'alternatives');
    renderSearchApp(PATH);
    const list = await alternatives();
    const table = screen.getByRole('radiogroup', { name: '항공권 고르기' });
    const notice = screen.getByText(NOTICE);
    const after = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(table.compareDocumentPosition(notice) & after).toBeTruthy();
    expect(notice.compareDocumentPosition(list) & after).toBeTruthy();

    const radios = within(list).getAllByRole('radio');
    expect(radios.map((r) => r.closest('label')!.textContent)).toEqual([
      '1박 줄이면 예산 안입니다.',
      '하루 일찍 떠나면 예산 안입니다.',
    ]);
    const first = radios[0]!.closest('article')!;
    expect(first).toHaveTextContent('12.20 (일)');
    expect(first).toHaveTextContent('12.18 (금) ~ 12.20 (일), 2박');
    expect(first).toHaveTextContent('635,200원');
    expect(first).toHaveTextContent('예산 대비 164,800원 여유');
    // 처음 고른 조합은 1순위 항공권 + 그 항공권의 1순위 숙소다
    expect(radios.some((r) => (r as HTMLInputElement).checked)).toBe(false);
    expect(await summary()).toHaveTextContent('909,000원');
  });

  it('대안을 고르면 그 항공권과 숙소를 보내고, 요청 표의 날짜는 처음 말한 날짜로 둔다', async () => {
    searchStarted(60_000, 'alternatives');
    const sent = spyChanges();
    renderSearchApp(PATH);
    const radio = () => screen.getByRole('radio', { name: '1박 줄이면 예산 안입니다.' });
    await alternatives();
    await userEvent.click(radio());

    const panel = await summary();
    await waitFor(() => expect(within(panel).getByText('635,200원')).toBeInTheDocument());
    expect(sent).toEqual([{ flightOfferId: 151, stayOfferId: 401, addonIds: [] }]);
    expect(radio()).toBeChecked();
    expect(within(panel).getByText('오카치마치 시티 호텔')).toBeInTheDocument();
    expect(screen.getByText('2026.12.21 (월)')).toBeInTheDocument();

    // 결과 목록의 항공권으로 다시 돌아올 수 있다
    await userEvent.click(within(rowsOf()[0]!).getAllByRole('radio')[0]!);
    await waitFor(() => expect(within(panel).getByText('909,000원')).toBeInTheDocument());
    expect(radio()).not.toBeChecked();
  });

  it('대안이 없거나, 깨진 대안만 있으면 안내도 그리지 않는다', async () => {
    const search = searchStarted(60_000, 'alternatives');
    const offers = offersOf(search, Date.now());
    const [a] = offers.alternatives!;
    let body: unknown = { ...offers, alternatives: undefined };
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/offers', () =>
        HttpResponse.json(ok(body)),
      ),
    );
    renderSearchApp(PATH);
    await waitFor(() => expect(rowsOf()).toHaveLength(2));
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    cleanup();

    body = { ...offers, alternatives: [null, { ...a!, flight: {} }, { ...a!, stay: null }] };
    renderSearchApp(PATH);
    await waitFor(() => expect(rowsOf()).toHaveLength(2));
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: /날짜를 바꾼/ })).not.toBeInTheDocument();
  });

  it('취향 반영 탭이 없어도 대안을 보인다', async () => {
    const search = searchStarted(60_000, 'alternatives');
    const offers = offersOf(search, Date.now());
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo/offers', () =>
        HttpResponse.json(ok({ ...offers, aiPicks: null })),
      ),
    );
    renderSearchApp(PATH);
    expect(within(await alternatives()).getAllByRole('radio')).toHaveLength(2);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });
});
