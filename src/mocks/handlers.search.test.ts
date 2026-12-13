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
