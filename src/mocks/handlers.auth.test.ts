import { env } from '@/shared/lib/env';
import { REFRESH_TTL_S, SESSION_TTL_S } from './fixtures/auth';

interface Tokens {
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresIn: number;
  sessionExpiresIn: number;
}

const T0 = Date.parse('2026-12-01T00:00:00Z');
const HOUR = 60 * 60 * 1000;

const post = (path: string, body: unknown) =>
  fetch(`${env.apiBaseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

async function login(): Promise<Tokens> {
  const response = await post('/auth/google', { idToken: 'mock:traveler' });
  const body = (await response.json()) as { result: { tokens: Tokens } };
  return body.result.tokens;
}

/** 토큰을 바꾼다. 성공하면 새 토큰 쌍, 거절되면 에러 코드 */
async function refresh(refreshToken: string): Promise<Tokens | string> {
  const response = await post('/auth/refresh', { refreshToken });
  const body = (await response.json()) as { code: string; result?: Tokens };
  return response.ok && body.result ? body.result : `${response.status} ${body.code}`;
}

async function refreshed(refreshToken: string): Promise<Tokens> {
  const next = await refresh(refreshToken);
  if (typeof next === 'string') throw new Error(`토큰을 바꾸지 못했다: ${next}`);
  return next;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); // 시각만 바꾼다. 타이머는 그대로 둔다 (MSW 의 지연이 돌아야 한다)
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Mock API 의 세션 수명 (백엔드와 같은 규칙)', () => {
  it('로그인하면 세션 끝까지 남은 시간을 함께 준다', async () => {
    const tokens = await login();

    expect(tokens.accessTokenExpiresIn).toBe(1800);
    expect(tokens.refreshTokenExpiresIn).toBe(REFRESH_TTL_S);
    expect(tokens.sessionExpiresIn).toBe(SESSION_TTL_S);
  });

  it('토큰을 바꿔도 세션 끝은 미뤄지지 않고, 남은 시간은 세션 끝을 넘지 않는다', async () => {
    let tokens = await login();
    for (let hours = 2; hours <= 10; hours += 2) {
      vi.setSystemTime(T0 + hours * HOUR);
      tokens = await refreshed(tokens.refreshToken);
      expect(tokens.sessionExpiresIn).toBe(SESSION_TTL_S - hours * 3600);
    }

    // 세션이 2시간 남았다: refresh token 도 2시간만 산다
    expect(tokens.refreshTokenExpiresIn).toBe(7200);

    vi.setSystemTime(T0 + SESSION_TTL_S * 1000 - 10 * 60 * 1000);
    tokens = await refreshed(tokens.refreshToken);
    expect(tokens).toMatchObject({
      accessTokenExpiresIn: 600,
      refreshTokenExpiresIn: 600,
      sessionExpiresIn: 600,
    });
  });

  it('오래 쓰지 않아 만료된 토큰은 AUTH401_4 로 거절한다. 다시 보내도 같은 답이다', async () => {
    const { refreshToken } = await login();

    vi.setSystemTime(T0 + REFRESH_TTL_S * 1000);

    expect(await refresh(refreshToken)).toBe('401 AUTH401_4');
    expect(await refresh(refreshToken)).toBe('401 AUTH401_4');
  });

  it('세션이 1분도 남지 않았으면 토큰을 바꿔 주지 않고 AUTH401_4 로 거절한다', async () => {
    let tokens = await login();
    for (let hours = 2; hours <= 10; hours += 2) {
      vi.setSystemTime(T0 + hours * HOUR);
      tokens = await refreshed(tokens.refreshToken);
    }

    vi.setSystemTime(T0 + SESSION_TTL_S * 1000 - 60_000);
    tokens = await refreshed(tokens.refreshToken);
    expect(tokens.sessionExpiresIn).toBe(60);

    vi.setSystemTime(T0 + SESSION_TTL_S * 1000 - 59_000);
    expect(await refresh(tokens.refreshToken)).toBe('401 AUTH401_4');
  });

  it('이미 쓴 토큰과 모르는 토큰은 AUTH401_3 이다. 이미 쓴 토큰은 수명이 지난 뒤에도 그렇다', async () => {
    const { refreshToken } = await login();
    await refreshed(refreshToken);

    expect(await refresh(refreshToken)).toBe('401 AUTH401_3');
    expect(await refresh('아무 값')).toBe('401 AUTH401_3');

    vi.setSystemTime(T0 + SESSION_TTL_S * 1000 + HOUR);
    expect(await refresh(refreshToken)).toBe('401 AUTH401_3');
  });
});
