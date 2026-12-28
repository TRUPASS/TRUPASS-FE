import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { failure } from '@/mocks/fixtures/auth';
import { mockDb } from '@/mocks/db';
import { signInMock } from '@/test/mockSession';
import { renderSearchApp, where } from '@/test/searchApp';
import { server } from '@/test/server';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));
vi.mock('@/features/search/SearchGlobe', () => ({
  Globe: () => <canvas role="img" aria-label="예시 지구본" />,
  LiveSearchGlobe: () => <canvas role="img" aria-label="지구본" />,
}));

const PATH = '/search/progress?searchId=1&versionNo=1';
const ANSWERS = '*/searches/:searchId/versions/:versionNo/answers';

/** 답을 기다리는 검색을 연다. 보낸 답을 모은다 */
async function open(ago = 60_000) {
  const user = signInMock();
  mockDb.createSearch({
    userId: user.userId,
    flightSentence: '여행 가고 싶어',
    staySentence: '역에서 가까운 숙소',
    experienceSentence: '',
    scenario: 'askBack',
    askBack: true,
    startedAt: Date.now() - ago,
  });
  const bodies: unknown[] = [];
  const asked = { progress: 0 };
  server.events.on('request:start', ({ request }) => {
    if (request.url.endsWith('/answers'))
      void request
        .clone()
        .json()
        .then((b) => bodies.push(b));
    if (request.url.endsWith('/progress')) asked.progress += 1;
  });
  const router = renderSearchApp(PATH);
  await screen.findByRole('heading', { name: '조금만 더 알려 주세요' });
  return { router, bodies, asked };
}
afterEach(() => server.events.removeAllListeners());

const group = (name: string) => screen.getByRole('radiogroup', { name });
const pick = (question: string, choice: RegExp) =>
  userEvent.click(within(group(question)).getByRole('radio', { name: choice }));
const send = () => userEvent.click(screen.getByRole('button', { name: '이 조건으로 검색' }));
const refuse = (status: number, code: string, message: string) =>
  server.use(http.post(ANSWERS, () => HttpResponse.json(failure(code, message), { status })));

describe('검색 중: 부족한 조건 질문', () => {
  it('질문과 선택지를 그대로 보이고, 답을 기다리는 동안 다시 묻지 않는다', async () => {
    const { asked } = await open();
    expect(within(group('어느 도시로 여행하세요?')).getAllByRole('radio')).toHaveLength(12);
    expect(within(group('언제 여행하세요?')).getAllByRole('radio')).toHaveLength(3);
    expect(within(group('몇 명이 여행하세요?')).getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByText('여행 가고 싶어')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '검색 취소' })).toBeEnabled();
    const before = asked.progress;
    await new Promise((done) => setTimeout(done, 1800));
    expect(asked.progress).toBe(before);
  });

  it('고른 값을 한 번에 보내고 같은 검색을 이어 그린다', async () => {
    const { router, bodies } = await open();
    await pick('어느 도시로 여행하세요?', /도쿄/);
    await pick('언제 여행하세요?', /4주|5주/);
    await pick('몇 명이 여행하세요?', /2명/);
    await send();

    expect(await screen.findByRole('img', { name: '지구본' })).toBeInTheDocument();
    expect(where(router)).toBe(PATH);
    expect(bodies).toEqual([
      {
        destinationCityCode: 'TYO',
        departureDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
        returnDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as string,
        travelers: 2,
      },
    ]);
  });

  it('날짜와 인원을 직접 적을 수 있고, 오는 날은 비워도 된다', async () => {
    const { bodies } = await open();
    await pick('어느 도시로 여행하세요?', /부산/);
    fireEvent.change(screen.getByLabelText('가는 날'), { target: { value: '2099-02-05' } });
    await userEvent.type(screen.getByLabelText('인원 직접 적기'), '7');
    await send();
    await screen.findByRole('img', { name: '지구본' });
    expect(bodies).toEqual([
      { destinationCityCode: 'PUS', departureDate: '2099-02-05', travelers: 7 },
    ]);
  });

  it('꼭 답해야 하는 질문을 비우면 보내지 않고 그 질문으로 커서를 옮긴다', async () => {
    const { bodies } = await open();
    await send();
    expect(screen.getByText('여행할 도시를 골라 주세요.')).toBeInTheDocument();
    expect(screen.getByText('가는 날을 골라 주세요.')).toBeInTheDocument();
    expect(group('어느 도시로 여행하세요?')).toContainElement(
      document.activeElement as HTMLElement,
    );
    expect(bodies).toEqual([]);
  });

  const answer = async () => {
    await pick('어느 도시로 여행하세요?', /도쿄/);
    fireEvent.change(screen.getByLabelText('가는 날'), { target: { value: '2099-02-05' } });
    await send();
  };

  it.each([
    [422, 'SEARCH422_1', '아직 지원하지 않는 도시입니다.'],
    [409, 'SEARCH409_1', '이미 진행 중인 검색이 있습니다.'],
  ])('%i %s 면 서버 문장을 보이고 답을 남겨 둔다', async (status, code, message) => {
    await open();
    refuse(status, code, message);
    await answer();
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByLabelText('가는 날')).toHaveValue('2099-02-05');
    expect(screen.getByRole('button', { name: '이 조건으로 검색' })).toBeEnabled();
  });

  it('이미 답한 검색(SEARCH409_3)이면 진행 상태를 다시 읽어 이어 그린다', async () => {
    await open();
    mockDb.updateSearch(1, 1, { answeredAt: Date.now() });
    await answer();
    expect(await screen.findByRole('img', { name: '지구본' })).toBeInTheDocument();
  });

  it('30분이 지났으면(SEARCH410_1) 새 검색으로 보내고 이유를 보인다', async () => {
    const { router } = await open();
    const message = '답변을 기다리는 시간이 지났습니다. 다시 검색해 주세요.';
    refuse(410, 'SEARCH410_1', message);
    await answer();
    await waitFor(() => expect(where(router)).toBe('/search'));
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('기다리는 검색을 취소할 수 있다', async () => {
    const { router } = await open();
    await userEvent.click(screen.getByRole('button', { name: '검색 취소' }));
    await waitFor(() => expect(where(router)).toBe('/search'));
  });

  it('결과 주소로 열어도 질문 화면으로 간다', async () => {
    const { router } = await open();
    await router.navigate('/results?searchId=1&versionNo=1');
    await waitFor(() => expect(where(router)).toBe(PATH));
    expect(await screen.findByText('어느 도시로 여행하세요?')).toBeInTheDocument();
  });
});
