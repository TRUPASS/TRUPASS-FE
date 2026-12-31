import { http, HttpResponse } from 'msw';
import { logout } from '@/shared/api/auth';
import { apiClient } from '@/shared/api/client';
import { env } from '@/shared/lib/env';
import { server } from '@/test/server';
import { AccountChangedError } from './accountChanged';
import { authFetchAs, refreshSession } from './authFetch';
import { session, sessionFrom, type Session } from './session';

const USER = { userId: 7, email: 'traveler@example.com', name: '여행자', pictureUrl: null };
const ok = (result: unknown) =>
  HttpResponse.json({ isSuccess: true, code: 'COMMON200', message: '성공했습니다.', result });
const fail = (status: number, code: string) =>
  HttpResponse.json({ isSuccess: false, code, message: code }, { status });

function signIn(over: Partial<Session> = {}) {
  session.set({
    ...sessionFrom(
      {
        accessToken: 'access-1',
        accessTokenExpiresIn: 1800,
        refreshToken: 'refresh-1',
        refreshTokenExpiresIn: 1_209_600,
      },
      USER,
    ),
    ...over,
  });
}

/**
 * 백엔드처럼 동작하는 가짜 서버: 유효한 access token 만 받고, refresh token 은 한 번만 쓸 수 있다.
 * 호출 기록(calls)으로 몇 번 바꿨는지 본다.
 */
function backend({ valid = new Set(['access-1']) } = {}) {
  const calls: string[] = [];
  const used = new Set<string>();
  let n = 1;
  server.use(
    http.get('*/users/me', ({ request }) => {
      const token = request.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
      calls.push(`me ${token || '(없음)'}`);
      if (!token) return fail(401, 'COMMON401');
      return valid.has(token) ? ok(USER) : fail(401, 'COMMON401_1');
    }),
    http.post('*/auth/refresh', async ({ request }) => {
      const { refreshToken } = (await request.json()) as { refreshToken: string };
      calls.push(`refresh ${refreshToken}`);
      if (used.has(refreshToken) || !refreshToken.startsWith('refresh-'))
        return fail(401, 'AUTH401_3');
      used.add(refreshToken);
      n += 1;
      valid.add(`access-${n}`);
      return ok({
        tokenType: 'Bearer',
        accessToken: `access-${n}`,
        accessTokenExpiresIn: 1800,
        refreshToken: `refresh-${n}`,
        refreshTokenExpiresIn: 1_209_600,
      });
    }),
  );
  return { calls, valid };
}

describe('authFetch (API 클라이언트)', () => {
  it('로그인 상태면 access token 을 붙인다. 로그인하지 않았으면 붙이지 않는다', async () => {
    const { calls } = backend();
    await apiClient.GET('/users/me');
    signIn();
    const res = await apiClient.GET('/users/me');

    expect(calls).toEqual(['me (없음)', 'me access-1']);
    expect(res.data?.result?.email).toBe('traveler@example.com');
  });

  it('401 을 받으면 토큰 쌍을 바꿔 같은 요청을 한 번 더 보낸다', async () => {
    const { calls } = backend({ valid: new Set() }); // 서버가 access-1 을 더는 받지 않는다
    signIn();

    const res = await apiClient.GET('/users/me');

    expect(res.response.status).toBe(200);
    expect(calls).toEqual(['me access-1', 'refresh refresh-1', 'me access-2']);
    expect(session.get()).toMatchObject({ accessToken: 'access-2', refreshToken: 'refresh-2' });
  });

  it('401 뒤에 다시 보낼 때 재확인 토큰(X-Step-Up-Token) 헤더를 그대로 싣는다', async () => {
    const { calls, valid } = backend({ valid: new Set() }); // 서버가 access-1 을 더는 받지 않는다
    const seen: (string | null)[] = [];
    server.use(
      http.delete('*/passkeys/:passkeyId', ({ request }) => {
        const token = request.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
        calls.push(`delete ${token}`);
        seen.push(request.headers.get('X-Step-Up-Token'));
        return valid.has(token) ? ok(undefined) : fail(401, 'COMMON401_1');
      }),
    );
    signIn();

    const res = await apiClient.DELETE('/passkeys/{passkeyId}', {
      params: { path: { passkeyId: 3 }, header: { 'X-Step-Up-Token': 'step-up-1' } },
    });

    expect(res.response.status).toBe(200);
    expect(calls).toEqual(['delete access-1', 'refresh refresh-1', 'delete access-2']);
    expect(seen).toEqual(['step-up-1', 'step-up-1']);
  });

  it('만료 시각이 지났으면 보내기 전에 먼저 바꾼다', async () => {
    const { calls } = backend();
    signIn({ accessExpiresAt: Date.now() - 1000 });

    await apiClient.GET('/users/me');

    expect(calls).toEqual(['refresh refresh-1', 'me access-2']);
  });

  it('동시에 여러 요청이 401 을 받아도 토큰은 한 번만 바꾼다 (refresh token 은 한 번만 쓸 수 있다)', async () => {
    const { calls } = backend({ valid: new Set() });
    signIn();

    const results = await Promise.all([
      apiClient.GET('/users/me'),
      apiClient.GET('/users/me'),
      apiClient.GET('/users/me'),
    ]);

    expect(results.map((r) => r.response.status)).toEqual([200, 200, 200]);
    expect(calls.filter((c) => c.startsWith('refresh'))).toEqual(['refresh refresh-1']);
    expect(session.get()?.refreshToken).toBe('refresh-2');
  });

  it('refresh token 까지 거절되면 로그인 상태를 지우고 401 을 그대로 돌려준다', async () => {
    const { calls } = backend({ valid: new Set() });
    signIn({ refreshToken: 'stolen' });

    const res = await apiClient.GET('/users/me');

    expect(res.response.status).toBe(401);
    expect(calls).toEqual(['me access-1', 'refresh stolen']);
    expect(session.get()).toBeNull();
  });

  describe('토큰을 바꾸지 못했을 때 로그인 상태가 끝난 이유', () => {
    /** 재발급 요청에 정해 둔 응답을 준다. 돌려주는 값으로 몇 번 불렸는지 본다 */
    function refreshAnswers(answer: () => Response) {
      const seen = { count: 0 };
      server.use(
        http.post('*/auth/refresh', () => {
          seen.count += 1;
          return answer();
        }),
      );
      return seen;
    }

    it('AUTH401_4(세션 만료)면 만료로 끝낸다', async () => {
      backend({ valid: new Set() });
      refreshAnswers(() => fail(401, 'AUTH401_4'));
      signIn();

      const res = await apiClient.GET('/users/me');

      expect(res.response.status).toBe(401);
      expect(session.get()).toBeNull();
      expect(session.ended()).toBe('expired');
    });

    it('AUTH401_3(모르는 · 폐기된 토큰)이면 폐기로 끝낸다', async () => {
      backend({ valid: new Set() });
      signIn({ refreshToken: 'stolen' });

      await apiClient.GET('/users/me');

      expect(session.get()).toBeNull();
      expect(session.ended()).toBe('revoked');
    });

    it('에러 코드를 읽을 수 없는 401 도 폐기로 끝낸다 (만료 안내를 잘못 띄우지 않는다)', async () => {
      backend({ valid: new Set() });
      refreshAnswers(() => new HttpResponse(null, { status: 401 }));
      signIn();

      await apiClient.GET('/users/me');

      expect(session.get()).toBeNull();
      expect(session.ended()).toBe('revoked');
    });

    it('서버 오류(5xx)면 로그인 상태를 그대로 둔다', async () => {
      backend({ valid: new Set() });
      refreshAnswers(() => fail(503, 'COMMON503'));
      signIn();

      const res = await apiClient.GET('/users/me');

      expect(res.response.status).toBe(401);
      expect(session.get()?.refreshToken).toBe('refresh-1');
      expect(session.ended()).toBeNull();
    });

    it('서버에 닿지 못했으면 로그인 상태를 그대로 둔다', async () => {
      backend({ valid: new Set() });
      refreshAnswers(() => HttpResponse.error());
      signIn();

      await apiClient.GET('/users/me');

      expect(session.get()?.refreshToken).toBe('refresh-1');
      expect(session.ended()).toBeNull();
    });

    it('저장해 둔 세션 끝을 이미 넘겼으면 토큰을 바꾸러 가지 않고 만료로 끝낸다', async () => {
      const { calls } = backend();
      signIn({ sessionExpiresAt: Date.now() - 5 * 60_000 });

      const res = await apiClient.GET('/users/me');

      expect(res.response.status).toBe(401);
      expect(calls).toEqual(['me (없음)']);
      expect(session.get()).toBeNull();
      expect(session.ended()).toBe('expired');
    });

    it('refresh token 만료 시각을 이미 넘겼을 때도 같다 (세션 끝이 없는 예전 저장값)', async () => {
      const { calls } = backend();
      signIn({
        accessExpiresAt: Date.now() - 20 * 60_000,
        refreshExpiresAt: Date.now() - 5 * 60_000,
      });

      await apiClient.GET('/users/me');

      expect(calls).toEqual(['me (없음)']);
      expect(session.ended()).toBe('expired');
    });

    it('만료 시각을 막 지났으면 서버에 묻고, 서버가 받아 주면 로그인이 이어진다', async () => {
      const { calls } = backend();
      signIn({ accessExpiresAt: Date.now() - 2000, sessionExpiresAt: Date.now() - 1000 });

      const res = await apiClient.GET('/users/me');

      expect(res.response.status).toBe(200);
      expect(calls).toEqual(['refresh refresh-1', 'me access-2']);
      expect(session.ended()).toBeNull();
    });
  });

  describe('세션 끝 시각 (sessionExpiresIn)', () => {
    const renewed = (extra: object) =>
      server.use(
        http.post('*/auth/refresh', () =>
          ok({
            tokenType: 'Bearer',
            accessToken: 'access-1',
            accessTokenExpiresIn: 1800,
            refreshToken: 'refresh-2',
            refreshTokenExpiresIn: 3600,
            ...extra,
          }),
        ),
      );

    it('재발급 응답의 세션 끝 시각을 저장한다', async () => {
      backend();
      renewed({ sessionExpiresIn: 3600 });
      signIn({ accessExpiresAt: Date.now() - 1000 });
      const before = Date.now();

      await apiClient.GET('/users/me');

      const end = session.get()?.sessionExpiresAt ?? 0;
      expect(end).toBeGreaterThanOrEqual(before + 3_600_000);
      expect(end).toBeLessThanOrEqual(Date.now() + 3_600_000);
      expect(JSON.parse(localStorage.getItem('tp.auth')!).sessionExpiresAt).toBe(end);
    });

    it('응답에 없으면(예전 백엔드) 세션 끝 없이 저장하고 로그인은 이어진다', async () => {
      backend();
      renewed({});
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const res = await apiClient.GET('/users/me');

      expect(res.response.status).toBe(200);
      const now = session.get();
      expect(now?.refreshToken).toBe('refresh-2');
      expect(now && 'sessionExpiresAt' in now).toBe(false);
    });
  });

  it('다른 탭이 먼저 바꿔 두었으면 그 토큰을 쓰고 다시 바꾸지 않는다', async () => {
    const { calls, valid } = backend({ valid: new Set() });
    signIn();
    // 다른 탭이 refresh-1 을 쓰고 받은 새 쌍을 저장소에 적었다
    valid.add('access-9');
    const fresh = { ...session.get()!, accessToken: 'access-9', refreshToken: 'refresh-9' };
    localStorage.setItem('tp.auth', JSON.stringify(fresh));

    const res = await apiClient.GET('/users/me');

    expect(res.response.status).toBe(200);
    expect(calls).toEqual(['me access-1', 'me access-9']);
  });

  it('바꾸는 사이 다른 탭에서 다른 계정으로 로그인했으면 그 토큰으로 다시 보내지 않는다', async () => {
    const { calls, valid } = backend({ valid: new Set() });
    signIn();
    // 다른 탭이 다른 사람으로 로그인해 저장소를 바꿨다
    valid.add('access-other');
    const other = {
      ...session.get()!,
      accessToken: 'access-other',
      refreshToken: 'refresh-other',
      user: { ...USER, userId: 8, email: 'other@example.com' },
    };
    localStorage.setItem('tp.auth', JSON.stringify(other));

    const res = await apiClient.GET('/users/me');

    expect(res.response.status).toBe(401);
    expect(calls).toEqual(['me access-1']);
  });

  it('보내기 전에 바꾼 토큰이 다른 사람의 것이면 토큰 없이 보낸다', async () => {
    const { calls, valid } = backend();
    signIn({ accessExpiresAt: Date.now() - 1000 });
    valid.add('access-other');
    const other = {
      ...session.get()!,
      accessToken: 'access-other',
      accessExpiresAt: Date.now() + 1_800_000,
      refreshToken: 'refresh-other',
      user: { ...USER, userId: 8, email: 'other@example.com' },
    };
    localStorage.setItem('tp.auth', JSON.stringify(other));

    const res = await apiClient.GET('/users/me');

    expect(res.response.status).toBe(401);
    expect(calls).toEqual(['me (없음)']);
  });

  describe('토큰을 바꾸는 응답을 기다리는 사이 세션이 바뀌면', () => {
    const OTHER = { ...USER, userId: 8, email: 'other@example.com' };
    /** refresh 응답을 붙잡아 두었다가 open() 을 부르면 보낸다 (revoked 면 401. code 는 그때의 에러 코드) */
    function heldRefresh({ revoked = false, code = 'AUTH401_3' } = {}) {
      let open!: () => void;
      const gate = new Promise<void>((r) => (open = r));
      let asked!: () => void;
      const started = new Promise<void>((r) => (asked = r));
      server.use(
        http.post('*/auth/refresh', async () => {
          asked();
          await gate;
          if (revoked) return fail(401, code);
          return ok({
            tokenType: 'Bearer',
            accessToken: 'access-late',
            accessTokenExpiresIn: 1800,
            refreshToken: 'refresh-late',
            refreshTokenExpiresIn: 1_209_600,
          });
        }),
      );
      return { started, open };
    }
    const sessionOf = (user: typeof USER, token: string) =>
      sessionFrom(
        {
          accessToken: `access-${token}`,
          accessTokenExpiresIn: 1800,
          refreshToken: `refresh-${token}`,
          refreshTokenExpiresIn: 1_209_600,
        },
        user,
      );
    const signInAs = (user: typeof USER, token: string) => session.set(sessionOf(user, token));
    /** 다른 탭이 저장소만 바꾼 상태 (이 탭에 storage 이벤트가 아직 오지 않아 메모리 값은 그대로다) */
    const storeFromOtherTab = (user: typeof USER, token: string) =>
      localStorage.setItem('tp.auth', JSON.stringify(sessionOf(user, token)));

    it('요청의 시간 제한이 먼저 지나면 보내지 않고 끝낸다. 재발급은 이어져 받은 토큰을 저장한다', async () => {
      const { calls } = backend();
      const held = heldRefresh();
      signIn({ accessExpiresAt: Date.now() - 1000 });
      const limit = new AbortController();

      const pending = apiClient.GET('/users/me', { signal: limit.signal });
      await held.started;
      limit.abort(new DOMException('시간 초과', 'TimeoutError'));
      await expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });

      held.open();
      await vi.waitFor(() => expect(session.get()?.accessToken).toBe('access-late'));
      expect(calls).toEqual([]);
    });

    it('정상 갱신이면 받은 토큰을 저장한다', async () => {
      backend();
      const held = heldRefresh();
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      held.open();
      await pending;

      expect(session.get()).toMatchObject({
        accessToken: 'access-late',
        refreshToken: 'refresh-late',
      });
    });

    it('로그아웃했으면 늦게 온 토큰으로 로그인 상태를 되살리지 않는다', async () => {
      const { calls } = backend();
      const held = heldRefresh();
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      session.clear();
      held.open();
      const res = await pending;

      expect(session.get()).toBeNull();
      expect(res.response.status).toBe(401);
      expect(calls).toEqual(['me (없음)']);
    });

    it('다른 계정으로 로그인했으면 그 세션을 덮지 않고, 이 요청에도 쓰지 않는다', async () => {
      const { calls, valid } = backend();
      valid.add('access-other');
      const held = heldRefresh();
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      signInAs(OTHER, 'other');
      held.open();
      await pending;

      expect(session.get()).toMatchObject({ refreshToken: 'refresh-other', user: { userId: 8 } });
      expect(calls).toEqual(['me (없음)']);
    });

    it('직접 로그아웃한 뒤 늦게 온 세션 만료 응답이 이유를 만료로 바꾸지 않는다', async () => {
      backend();
      const held = heldRefresh({ revoked: true, code: 'AUTH401_4' });
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      session.end('signed-out');
      held.open();
      await pending;

      expect(session.get()).toBeNull();
      expect(session.ended()).toBe('signed-out');
    });

    it('직접 로그아웃한 뒤 늦게 온 AUTH401_3(로그아웃으로 폐기됨)은 이미 로그아웃한 것으로 본다 (폐기 안내를 띄우지 않는다)', async () => {
      backend();
      const held = heldRefresh({ revoked: true, code: 'AUTH401_3' });
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      session.end('signed-out');
      held.open();
      await pending;

      expect(session.get()).toBeNull();
      expect(session.ended()).toBe('signed-out');
    });

    it('재발급을 기다리는 사이 회원 정보를 저장했으면 새 토큰과 함께 저장한 회원 정보를 유지한다', async () => {
      backend();
      const held = heldRefresh();
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      // 같은 세션에서 회원 정보 저장 응답이 먼저 왔다 (refresh token 은 그대로)
      session.setUser(
        { ...USER, nickname: '새닉네임', profileCompleted: true },
        { confirmed: true },
      );
      held.open();
      await pending;

      expect(session.get()).toMatchObject({
        refreshToken: 'refresh-late',
        user: { nickname: '새닉네임', profileCompleted: true },
      });
      expect(session.confirmed()).toBe(true);
    });

    it('재발급이 끝나지 않아도 10초가 지나면 로그아웃 요청을 보낸다', async () => {
      backend();
      const held = heldRefresh();
      const sent: string[] = [];
      server.use(
        http.post('*/auth/logout', async ({ request }) => {
          sent.push(((await request.json()) as { refreshToken: string }).refreshToken);
          return ok(undefined);
        }),
      );
      signIn({ accessExpiresAt: Date.now() - 1000 });
      const pending = apiClient.GET('/users/me');
      await held.started;

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const out = logout();
        await vi.advanceTimersByTimeAsync(9_000);
        expect(sent).toEqual([]);
        await vi.advanceTimersByTimeAsync(1_500);
        vi.useRealTimers();
        await out;
        expect(sent).toEqual(['refresh-1']);
      } finally {
        vi.useRealTimers();
        held.open();
        await pending;
      }
    });

    it('로그아웃(서버 폐기) 응답이 오지 않아도 10초가 지나면 차례를 놓아, 다음 로그인의 재발급이 멈추지 않는다', async () => {
      const { calls } = backend();
      // 한 번에 하나씩 주는 Web Locks (jsdom 에는 없다)
      let tail: Promise<unknown> = Promise.resolve();
      const request = (_name: string, ...rest: unknown[]) => {
        const callback = rest.at(-1) as () => Promise<unknown>;
        const turn = tail.then(() => callback());
        tail = turn.catch(() => null);
        return turn;
      };
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
      onTestFinished(() => void Reflect.deleteProperty(navigator, 'locks'));
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let asked!: () => void;
      const started = new Promise<void>((r) => (asked = r));
      server.use(
        http.post('*/auth/logout', async () => {
          asked();
          await gate;
          return ok(undefined);
        }),
      );
      signIn();

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      try {
        const out = logout();
        await started;
        signInAs(OTHER, 'other');
        const refreshed = refreshSession('refresh-other');
        await vi.advanceTimersByTimeAsync(9_000);
        expect(calls).toEqual([]);
        await vi.advanceTimersByTimeAsync(1_500);
        vi.useRealTimers();
        expect((await refreshed)?.user.userId).toBe(OTHER.userId);
        expect(calls).toEqual(['refresh refresh-other']);
        release();
        await out;
      } finally {
        vi.useRealTimers();
        release();
      }
    });

    it('로그아웃 요청은 진행 중인 재발급이 끝난 뒤에 보내고, 재발급이 받은 새 토큰은 저장하지 않는다', async () => {
      backend();
      const held = heldRefresh();
      const sent: string[] = [];
      server.use(
        http.post('*/auth/logout', async ({ request }) => {
          sent.push(((await request.json()) as { refreshToken: string }).refreshToken);
          return ok(undefined);
        }),
      );
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      const out = logout();
      // 이 기기의 로그인 상태는 바로 지운다
      expect(session.get()).toBeNull();
      await new Promise((r) => setTimeout(r, 50));
      // 재발급이 서버에 닿기 전에 로그아웃이 먼저 가면, 백엔드가 늦게 온 재발급을 탈취로 보고 다른 기기 세션까지 폐기한다
      expect(sent).toEqual([]);

      held.open();
      await pending;
      await out;
      // 로그아웃은 원래 토큰으로 보낸다. 백엔드가 그 세션의 토큰(재발급이 받은 새 토큰 포함)을 모두 폐기한다
      expect(sent).toEqual(['refresh-1']);
      expect(session.get()).toBeNull();
      expect(session.ended()).toBe('signed-out');
    });

    it('로그아웃으로 폐기된 refresh token 이 401 을 받아도 그사이 로그인한 다른 계정은 지우지 않는다', async () => {
      backend();
      const held = heldRefresh({ revoked: true });
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      session.clear();
      signInAs(OTHER, 'other');
      held.open();
      await pending;

      expect(session.get()).toMatchObject({ refreshToken: 'refresh-other', user: { userId: 8 } });
    });

    it('다른 탭이 다른 계정으로 저장소를 바꾼 뒤 storage 이벤트가 오기 전이어도, 늦게 온 토큰으로 그 세션을 덮지 않는다', async () => {
      const { calls, valid } = backend();
      valid.add('access-other');
      const held = heldRefresh();
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      storeFromOtherTab(OTHER, 'other');
      held.open();
      await pending;

      expect(JSON.parse(localStorage.getItem('tp.auth')!)).toMatchObject({
        refreshToken: 'refresh-other',
        user: { userId: 8 },
      });
      expect(session.get()).toMatchObject({ refreshToken: 'refresh-other', user: { userId: 8 } });
      expect(calls).toEqual(['me (없음)']);
    });

    it('다른 탭이 다른 계정으로 저장소를 바꾼 뒤 storage 이벤트가 오기 전이어도, 늦은 401 이 그 세션을 지우지 않는다', async () => {
      backend();
      const held = heldRefresh({ revoked: true });
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      storeFromOtherTab(OTHER, 'other');
      held.open();
      await pending;

      expect(JSON.parse(localStorage.getItem('tp.auth')!)).toMatchObject({
        refreshToken: 'refresh-other',
        user: { userId: 8 },
      });
      expect(session.get()).toMatchObject({ refreshToken: 'refresh-other', user: { userId: 8 } });
    });

    it('같은 사람으로 다시 로그인했으면 늦게 온 토큰 대신 그 세션을 쓴다', async () => {
      const { calls, valid } = backend();
      valid.add('access-again');
      const held = heldRefresh();
      signIn({ accessExpiresAt: Date.now() - 1000 });

      const pending = apiClient.GET('/users/me');
      await held.started;
      signInAs(USER, 'again');
      held.open();
      const res = await pending;

      expect(res.response.status).toBe(200);
      expect(session.get()?.refreshToken).toBe('refresh-again');
      expect(calls).toEqual(['me access-again']);
    });
  });

  describe('시작한 사람에게 묶은 요청 (authFetchAs)', () => {
    const OTHER = { ...USER, userId: 8, email: 'other@example.com' };
    const otherSession = () =>
      sessionFrom(
        {
          accessToken: 'access-other',
          accessTokenExpiresIn: 1800,
          refreshToken: 'refresh-other',
          refreshTokenExpiresIn: 1_209_600,
        },
        OTHER,
      );
    const asUser = () => apiClient.GET('/users/me', { fetch: authFetchAs(USER.userId) });

    it('그 사람으로 로그인해 있으면 그대로 보내고, 401 이면 토큰을 바꿔 다시 보낸다', async () => {
      const { calls } = backend({ valid: new Set() });
      signIn();

      expect((await asUser()).response.status).toBe(200);
      expect(calls).toEqual(['me access-1', 'refresh refresh-1', 'me access-2']);
    });

    it('다른 탭이 다른 계정으로 바꾼 저장소를 토큰을 고를 때 읽었으면(storage 이벤트 전) 그 계정의 토큰으로 보내지 않는다', async () => {
      const { calls } = backend({ valid: new Set(['access-other']) });
      signIn({ accessExpiresAt: 0, refreshExpiresAt: 0 });
      localStorage.setItem('tp.auth', JSON.stringify(otherSession()));
      expect(session.get()?.user.userId).toBe(USER.userId); // 이 탭은 아직 모른다

      await expect(asUser()).rejects.toBeInstanceOf(AccountChangedError);
      expect(calls).toEqual([]);
    });

    it('토큰을 바꾸는 사이 다른 계정으로 바뀌었으면 토큰 없이도 보내지 않는다', async () => {
      const { calls } = backend({ valid: new Set(['access-other']) });
      signIn({ accessExpiresAt: 0 });
      localStorage.setItem('tp.auth', JSON.stringify(otherSession()));

      await expect(asUser()).rejects.toBeInstanceOf(AccountChangedError);
      expect(calls).toEqual([]);
    });

    it('401 뒤 토큰을 바꾸는 사이 다른 계정으로 바뀌었으면 401 대신 계정이 바뀌었다고 알린다', async () => {
      const { calls } = backend({ valid: new Set(['access-other']) });
      signIn();
      localStorage.setItem('tp.auth', JSON.stringify(otherSession())); // 이 탭은 아직 모른다

      await expect(asUser()).rejects.toBeInstanceOf(AccountChangedError);
      expect(calls).toEqual(['me access-1']);
      expect(session.get()?.user.userId).toBe(OTHER.userId);
    });

    it('401 뒤 토큰을 바꾸지 못했으면(세션이 끝남) 401 을 그대로 돌려준다', async () => {
      const { calls } = backend({ valid: new Set() });
      signIn({ refreshToken: 'unknown' });

      expect((await asUser()).response.status).toBe(401);
      expect(calls).toEqual(['me access-1', 'refresh unknown']);
      expect(session.get()).toBeNull();
    });

    it('로그아웃했으면 보내지 않는다', async () => {
      const { calls } = backend();

      await expect(asUser()).rejects.toBeInstanceOf(AccountChangedError);
      expect(calls).toEqual([]);
    });
  });

  it('로그인 · 재발급 · 로그아웃 경로와 다른 서버로 가는 요청에는 토큰을 싣지 않는다', async () => {
    let seen: string | null = 'unset';
    server.use(
      http.post('*/auth/logout', ({ request }) => {
        seen = request.headers.get('Authorization');
        return ok(undefined);
      }),
    );
    signIn();

    await apiClient.POST('/auth/logout', { body: { refreshToken: 'refresh-1' } });
    expect(seen).toBeNull();

    let outside: string | null = 'unset';
    server.use(
      http.get('https://elsewhere.example/users/me', ({ request }) => {
        outside = request.headers.get('Authorization');
        return ok(USER);
      }),
    );
    await apiClient.GET('/users/me', { baseUrl: 'https://elsewhere.example' });
    expect(outside).toBeNull();
    expect(env.apiBaseUrl).not.toContain('elsewhere');
  });
});
