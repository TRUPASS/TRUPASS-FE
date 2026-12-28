import { env } from '@/shared/lib/env';
import { session } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { mockDb } from './db';

interface Reply {
  status: number;
  code: string;
  result?: { searchId: number; versionNo: number; status: string }[];
}

/** 최근 검색을 부른다. query 는 "?limit=3" 같은 쿼리 문자열 */
async function recent(query = '', token = session.get()?.accessToken): Promise<Reply> {
  const response = await fetch(`${env.apiBaseUrl}/searches${query}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = (await response.json()) as Omit<Reply, 'status'>;
  return { ...body, status: response.status };
}

const outcome = (reply: Reply) => `${reply.status} ${reply.code}`;
const keys = (reply: Reply) => (reply.result ?? []).map((r) => `${r.searchId}-${r.versionNo}`);

/** 끝난 검색을 n 건 만든다 (뒤에 만든 것이 더 최근이다) */
function searched(userId: number, n: number) {
  for (let i = n; i >= 1; i -= 1) {
    mockDb.createSearch({
      userId,
      flightSentence: '12월 18일 인천에서 도쿄',
      staySentence: '',
      experienceSentence: '',
      startedAt: Date.now() - i * 60_000,
    });
  }
}

describe('Mock API 의 최근 검색 (GET /searches)', () => {
  it('로그인이 필요하다', async () => {
    expect(outcome(await recent())).toBe('401 COMMON401');
    expect(outcome(await recent('', 'wrong'))).toBe('401 COMMON401_1');
  });

  it('limit 을 적지 않으면 최근 5건, 적으면 그만큼 준다', async () => {
    const user = signInMock();
    searched(user.userId, 7);

    expect(keys(await recent())).toEqual(['7-1', '6-1', '5-1', '4-1', '3-1']);
    expect(keys(await recent('?limit=1'))).toEqual(['7-1']);
    expect(keys(await recent('?limit=20'))).toHaveLength(7);
  });

  it('limit 이 1–20 을 벗어나면 COMMON400_1 이다', async () => {
    signInMock();
    for (const limit of ['0', '21', '-1']) {
      expect(outcome(await recent(`?limit=${limit}`))).toBe('400 COMMON400_1');
    }
  });

  it('내 검색만 준다. 검색이 없으면 빈 목록이다', async () => {
    const other = signInMock({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    searched(other.userId, 2);
    const user = signInMock();

    expect(await recent()).toMatchObject({ status: 200, code: 'COMMON200', result: [] });
    searched(user.userId, 1);
    expect(keys(await recent())).toEqual(['3-1']);
  });
});

describe('Mock API 의 되묻기 답변 (POST …/answers)', () => {
  const ANSWER = { destinationCityCode: 'TYO', departureDate: '2099-02-05' };
  const post = async (path: string, body?: object) => {
    const response = await fetch(`${env.apiBaseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.get()!.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const { code, result } = (await response.json()) as {
      code: string;
      result?: { status: string };
    };
    return `${response.status} ${code}${result ? ` ${result.status}` : ''}`;
  };
  const answers = '/searches/1/versions/1/answers';
  const asking = (userId: number, ago = 60_000) =>
    mockDb.createSearch({
      userId,
      flightSentence: '여행 가고 싶어',
      staySentence: '',
      experienceSentence: '',
      scenario: 'askBack',
      askBack: true,
      startedAt: Date.now() - ago,
    });

  it('틀린 답은 거절하고 계속 기다린다. 답하면 이어 가고, 두 번은 받지 않는다', async () => {
    asking(signInMock().userId);
    expect(await post(answers, {})).toBe('422 SEARCH422_4');
    expect(await post(answers, ANSWER)).toBe('200 COMMON200 IN_PROGRESS');
    expect(await post(answers, ANSWER)).toBe('409 SEARCH409_3');
  });

  it('30분이 지났으면 SEARCH410_1 이다', async () => {
    asking(signInMock().userId, 31 * 60_000);
    expect(await post(answers, ANSWER)).toBe('410 SEARCH410_1');
  });

  it('기다리는 동안 새 검색을 시작할 수 있고, 그 검색이 도는 동안에는 답할 수 없다', async () => {
    asking(signInMock().userId);
    const body = { flightSentence: '도쿄', staySentence: '', experienceSentence: '' };
    expect(await post('/searches', body)).toBe('200 COMMON200 IN_PROGRESS');
    expect(await post(answers, ANSWER)).toBe('409 SEARCH409_1');
  });

  it('기다리는 검색을 취소할 수 있다', async () => {
    asking(signInMock().userId);
    expect(await post('/searches/1/versions/1/cancel')).toBe('200 COMMON200 CANCELED');
  });
});
