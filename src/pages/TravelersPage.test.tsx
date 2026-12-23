import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { routes } from '@/app/routes';
import { RequireSession } from '@/features/auth/RequireSession';
import { PayTravelers } from '@/features/pay/PayTravelers';
import { usePickTravelers } from '@/features/pay/usePickTravelers';
import { mockDb } from '@/mocks/db';
import { ok } from '@/mocks/fixtures/auth';
import { queryKeys } from '@/shared/api/queries/keys';
import type { SearchKey } from '@/shared/api/queries/searches';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { renderWithQuery } from '@/test/render';
import { server } from '@/test/server';
import { TravelersPage } from './TravelersPage';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

/** 보낸 여행자 요청 ('PUT /travelers/1' 처럼). 본문은 적지 않는다 */
function recordTravelerCalls() {
  const calls: string[] = [];
  server.use(
    http.all('*/travelers*', ({ request }) => {
      calls.push(`${request.method} ${new URL(request.url).pathname}`);
    }),
  );
  return calls;
}

let rendered: ReturnType<typeof renderWithQuery>;
function openPage() {
  const router = createMemoryRouter([{ path: routes.travelers, element: <TravelersPage /> }], {
    initialEntries: [routes.travelers],
  });
  rendered = renderWithQuery(<RouterProvider router={router} />);
}

type Added = Parameters<typeof mockDb.addTraveler>[0];
const traveler = (userId: number, change: Partial<Added> = {}): Added => ({
  userId,
  self: false,
  nameKo: null,
  familyName: 'KIM',
  givenName: 'MINSU',
  birthDate: '1993-07-09',
  gender: 'MALE',
  nationality: 'KR',
  passport: null,
  ...change,
});

const field = (name: string) => screen.getByLabelText(name);

describe('탑승객 · 투숙객 관리 (/account/travelers)', () => {
  it('여권까지 적어 등록하면 목록에 가린 여권번호와 "여권 정보 입력됨"이 보인다', async () => {
    signInMock();
    const calls = recordTravelerCalls();
    openPage();

    expect(await screen.findByText('등록된 여행자가 없습니다')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '여행자 추가' }));
    // 본인이 아직 없으면 본인으로 시작한다
    expect(screen.getByRole('checkbox', { name: '회원 본인입니다' })).toBeChecked();
    expect(field('국적')).toHaveValue('KR');
    await userEvent.type(field('한글 이름'), '홍길동');
    await userEvent.type(field('영문 성'), 'hong');
    await userEvent.type(field('영문 이름'), 'gildong');
    await userEvent.type(field('생년월일'), '1994-03-22');
    await userEvent.click(screen.getByRole('radio', { name: '여성' }));
    await userEvent.type(field('여권번호'), 'm12345678');
    await userEvent.type(field('만료일'), '2032-05-31');
    await userEvent.click(screen.getByRole('button', { name: '등록' }));

    const row = (await screen.findByText('홍길동 (HONG GILDONG)')).closest('li')!;
    expect(within(row).getByText('본인')).toBeInTheDocument();
    expect(within(row).getByText('여권 정보 입력됨')).toBeInTheDocument();
    expect(
      within(row).getByText(/\*{5}5678 · 2032\.05\.31 만료 · 대한민국 발급/),
    ).toBeInTheDocument();
    expect(calls).toEqual(['GET /travelers', 'POST /travelers']);
    // 여행자 · 여권 정보는 저장소에 남기지 않는다
    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toMatch(/HONG|홍길동|12345678/);
  });

  it('수정에서 기본 정보만 바꾸면 PUT /travelers/{id} 만, 여권을 새로 적으면 PUT …/passport 만 보낸다', async () => {
    const user = signInMock();
    const saved = mockDb.addTraveler(
      traveler(user.userId, {
        passport: { number: 'M12345678', expiresOn: '2032-05-31', issuingCountry: 'KR' },
      }),
    );
    const calls = recordTravelerCalls();
    openPage();

    await userEvent.click(await screen.findByRole('button', { name: 'KIM MINSU 수정' }));
    // 여권번호 전체는 다시 내려오지 않는다: 칸은 비우고 가린 번호를 예시 글로 보인다
    expect(field('여권번호')).toHaveValue('');
    expect(field('여권번호')).toHaveAttribute('placeholder', '*****5678');
    await userEvent.type(field('한글 이름'), '김민수');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText('김민수 (KIM MINSU)')).toBeInTheDocument();
    expect(calls.slice(1)).toEqual([`PUT /travelers/${saved.travelerId}`]);

    calls.length = 0;
    await userEvent.click(screen.getByRole('button', { name: '김민수 (KIM MINSU) 수정' }));
    await userEvent.type(field('여권번호'), 'M99990000');
    await userEvent.type(field('만료일'), '2033-01-01');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));
    expect(await screen.findByText(/\*{5}0000 · 2033\.01\.01 만료/)).toBeInTheDocument();
    expect(calls).toEqual([`PUT /travelers/${saved.travelerId}/passport`]);
  });

  it('이미 본인이 있는데 본인으로 저장하면(TRAVELER409_1) 기존 본인을 먼저 고치라고 안내한다', async () => {
    const user = signInMock();
    mockDb.addTraveler(
      traveler(user.userId, { self: true, familyName: 'HONG', givenName: 'GILDONG' }),
    );
    const other = mockDb.addTraveler(traveler(user.userId));
    openPage();

    await userEvent.click(await screen.findByRole('button', { name: 'KIM MINSU 수정' }));
    expect(screen.getByText(/이미 본인으로 등록한 여행자가 있습니다/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: '회원 본인입니다' }));
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      '본인 정보는 하나만 등록할 수 있습니다. 본인을 바꾸려면 기존 본인을 먼저 "본인 아님"으로 고쳐 주세요.',
    );
    expect(mockDb.findTraveler(other.travelerId)?.self).toBe(false);
  });

  it('서버가 만료된 여권이라고 거절하면(TRAVELER400_2) 서버 문구를 만료일 칸 아래에 둔다', async () => {
    const user = signInMock();
    mockDb.addTraveler(traveler(user.userId));
    // 화면은 기기 날짜로 확인했지만 서버의 한국 날짜로는 만료된 경우 (자정 무렵)
    server.use(
      http.put('*/travelers/:id/passport', () =>
        Response.json(
          { isSuccess: false, code: 'TRAVELER400_2', message: '유효기간이 지난 여권입니다.' },
          { status: 400 },
        ),
      ),
    );
    openPage();

    await userEvent.click(await screen.findByRole('button', { name: 'KIM MINSU 수정' }));
    await userEvent.type(field('여권번호'), 'M12345678');
    await userEvent.type(field('만료일'), '2032-01-01');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('유효기간이 지난 여권입니다.')).toBeInTheDocument();
    expect(field('만료일')).toHaveAttribute('aria-invalid', 'true');
  });

  it('그사이 지워진 여행자를 고치면(TRAVELER404_1) 목록을 다시 불러온다', async () => {
    const user = signInMock();
    const gone = mockDb.addTraveler(traveler(user.userId));
    openPage();

    await userEvent.click(await screen.findByRole('button', { name: 'KIM MINSU 수정' }));
    mockDb.deleteTraveler(gone.travelerId); // 다른 기기에서 지웠다
    await userEvent.type(field('한글 이름'), '김민수');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(
      await screen.findByText('여행자를 찾을 수 없습니다. 목록을 다시 불러왔습니다.'),
    ).toBeInTheDocument();
    expect(await screen.findByText('등록된 여행자가 없습니다')).toBeInTheDocument();
  });

  it('등록한 여권의 발급 국가만 바꿔도 여권을 고친 것으로 보고 번호 · 만료일을 다시 적게 한다', async () => {
    const user = signInMock();
    mockDb.addTraveler(
      traveler(user.userId, {
        passport: { number: 'M12345678', expiresOn: '2032-05-31', issuingCountry: 'KR' },
      }),
    );
    const calls = recordTravelerCalls();
    openPage();

    await userEvent.click(await screen.findByRole('button', { name: 'KIM MINSU 수정' }));
    expect(field('발급 국가')).toHaveValue('KR');
    await userEvent.selectOptions(field('발급 국가'), 'US');
    await userEvent.click(screen.getByRole('button', { name: '저장' }));

    expect(await screen.findByText('여권번호를 입력해 주세요.')).toBeInTheDocument();
    expect(screen.getByText('여권 만료일을 입력해 주세요.')).toBeInTheDocument();
    expect(calls.slice(1)).toEqual([]);
  });

  it('저장하는 동안에는 칸을 모두 잠근다', async () => {
    signInMock();
    let release: () => void = () => {};
    server.use(
      http.post('*/travelers', async () => {
        await new Promise<void>((r) => (release = r));
      }),
    );
    openPage();

    await userEvent.click(await screen.findByRole('button', { name: '여행자 추가' }));
    await userEvent.type(field('영문 성'), 'hong');
    await userEvent.type(field('영문 이름'), 'gildong');
    await userEvent.type(field('생년월일'), '1994-03-22');
    await userEvent.click(screen.getByRole('radio', { name: '여성' }));
    await userEvent.click(screen.getByRole('button', { name: '등록' }));

    await waitFor(() => expect(field('영문 성')).toBeDisabled());
    for (const name of [
      '한글 이름',
      '영문 이름',
      '생년월일',
      '국적',
      '여권번호',
      '만료일',
      '발급 국가',
    ]) {
      expect(field(name)).toBeDisabled();
    }
    expect(screen.getByRole('checkbox', { name: '회원 본인입니다' })).toBeDisabled();
    release();
    expect(await screen.findByText('HONG GILDONG')).toBeInTheDocument();
  });

  it('삭제하는 사이 늦게 온 목록 조회가 지운 여행자를 되살리지 않는다', async () => {
    const user = signInMock();
    mockDb.addTraveler(traveler(user.userId));
    openPage();
    await screen.findByText('KIM MINSU');

    // 다음 목록 조회는 지우기 전의 목록을 늦게 돌려준다
    const stale = {
      maxCount: 10,
      travelers: mockDb.travelersOf(user.userId).map((t) => ({ ...t, passport: null })),
    };
    let release: () => void = () => {};
    server.use(
      http.get(
        '*/travelers',
        async () => {
          await new Promise<void>((r) => (release = r));
          return HttpResponse.json(ok(stale));
        },
        { once: true },
      ),
    );
    const { client } = rendered;
    void client.refetchQueries({ queryKey: queryKeys.travelers });
    await userEvent.click(screen.getByRole('button', { name: 'KIM MINSU 삭제' }));
    await userEvent.click(screen.getByRole('button', { name: '삭제 확인' }));
    expect(await screen.findByText('등록된 여행자가 없습니다')).toBeInTheDocument();
    release();
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByText('KIM MINSU')).not.toBeInTheDocument();
  });

  it('최대 인원(maxCount)을 채우면 [여행자 추가]를 막는다', async () => {
    const user = signInMock();
    for (let i = 0; i < 10; i += 1) mockDb.addTraveler(traveler(user.userId));
    openPage();

    expect(await screen.findByText('여행자는 10명까지 등록할 수 있습니다.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '여행자 추가' })).toBeDisabled();
  });

  it('삭제는 한 번 더 묻고 지운다', async () => {
    const user = signInMock();
    mockDb.addTraveler(traveler(user.userId));
    openPage();

    await userEvent.click(await screen.findByRole('button', { name: 'KIM MINSU 삭제' }));
    await userEvent.click(screen.getByRole('button', { name: '삭제 확인' }));

    expect(await screen.findByText('등록된 여행자가 없습니다')).toBeInTheDocument();
    expect(mockDb.travelersOf(user.userId)).toEqual([]);
  });
});

/** 결제 확인처럼 고른 여행자를 화면이 들고 있는다 */
function PickTravelers({ searchKey }: { searchKey: SearchKey }) {
  return <PayTravelers selection={usePickTravelers(searchKey)} />;
}

describe('결제 확인의 탑승객 · 투숙객 고르기', () => {
  it('검색 인원을 불러오지 못하면 그렇게 알리고 다시 시도 · 검색 결과로 가는 길을 둔다', async () => {
    signInMock();
    server.use(
      http.get('*/searches/:searchId/versions/:versionNo', () =>
        HttpResponse.json(
          { isSuccess: false, code: 'SEARCH404_1', message: '검색을 찾을 수 없습니다.' },
          { status: 404 },
        ),
      ),
    );
    const router = createMemoryRouter(
      [
        {
          path: routes.checkout,
          element: <PickTravelers searchKey={{ searchId: 9, versionNo: 1 }} />,
        },
      ],
      { initialEntries: [routes.checkout] },
    );
    renderWithQuery(<RouterProvider router={router} />);

    expect(
      await screen.findByText('검색 인원을 불러오지 못했습니다.', {}, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(screen.getByText('인원 확인 못 함')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '검색 결과로' })).toHaveAttribute(
      'href',
      '/results?searchId=9&versionNo=1',
    );
    expect(screen.getByRole('button', { name: '고르기 · 수정' })).toBeDisabled();
  });

  it('검색 인원(성인 2명)만큼 고른다. 처음에는 본인이 골라져 있고, 다 고르면 나머지는 잠긴다', async () => {
    const user = signInMock();
    mockDb.createSearch({
      userId: user.userId,
      flightSentence: '12월 18일 인천에서 도쿄',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now() - 60_000,
    });
    mockDb.addTraveler(
      traveler(user.userId, { self: true, familyName: 'HONG', givenName: 'GILDONG' }),
    );
    mockDb.addTraveler(traveler(user.userId));
    mockDb.addTraveler(traveler(user.userId, { familyName: 'LEE', givenName: 'JIWOO' }));
    const router = createMemoryRouter(
      [
        {
          path: routes.checkout,
          element: <PickTravelers searchKey={{ searchId: 1, versionNo: 1 }} />,
        },
      ],
      { initialEntries: [routes.checkout] },
    );
    renderWithQuery(<RouterProvider router={router} />);

    expect(await screen.findByText('성인 2명 · 1명 고름')).toBeInTheDocument();
    expect(screen.getByText('HONG GILDONG')).toBeInTheDocument();
    expect(screen.getByText(/1명 더 골라 주세요/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: '고르기 · 수정' }));
    const dialog = screen.getByRole('dialog', { name: '탑승객 · 투숙객 고르기' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'KIM MINSU 선택' }));
    expect(within(dialog).getByText('2 / 2명 고름')).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: 'LEE JIWOO 선택' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: '완료' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('성인 2명 · 2명 고름')).toBeInTheDocument();
    // 고른 여행자 중 여권이 없는 사람이 있으면 알린다
    expect(screen.getByText(/여권 정보가 없는 여행자가 있습니다/)).toBeInTheDocument();
  });

  it('여행자를 입력하는 사이 다른 탭에서 다른 계정으로 로그인하면, 앞 사람이 입력하던 내용을 남기지 않는다', async () => {
    const user = signInMock();
    mockDb.createSearch({
      userId: user.userId,
      flightSentence: '12월 18일 인천에서 도쿄',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now() - 60_000,
    });
    const router = createMemoryRouter(
      [
        {
          path: routes.checkout,
          element: (
            <RequireSession>
              <PickTravelers searchKey={{ searchId: 1, versionNo: 1 }} />
            </RequireSession>
          ),
        },
      ],
      { initialEntries: [routes.checkout] },
    );
    renderWithQuery(<RouterProvider router={router} />);

    expect(await screen.findByText('성인 2명 · 0명 고름')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '고르기 · 수정' }));
    await userEvent.click(await screen.findByRole('button', { name: '여행자 추가' }));
    await userEvent.type(screen.getByLabelText('영문 성'), 'KIM');

    signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른사람' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByDisplayValue('KIM')).toBeNull();
  });
});
