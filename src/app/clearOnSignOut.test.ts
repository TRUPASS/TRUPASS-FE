import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/shared/api/queries/keys';
import { session } from '@/shared/auth/session';
import { signInMock } from '@/test/mockSession';
import { clearOnSignOut } from './clearOnSignOut';

describe('로그아웃하면 받아 둔 값 비우기', () => {
  it('로그아웃하면 검색 · 추천 장소 캐시를 비우고, 토큰만 바뀌면 그대로 둔다', () => {
    signInMock();
    const client = new QueryClient();
    const stop = clearOnSignOut(client);
    client.setQueryData(queryKeys.places(1, 1), { recommendationNo: 1 });

    // 같은 사람의 토큰 교체
    session.set({ ...session.get()!, accessToken: 'next-access' });
    expect(client.getQueryData(queryKeys.places(1, 1))).toEqual({ recommendationNo: 1 });

    const cancel = vi.spyOn(client, 'cancelQueries');
    session.clear();
    expect(cancel).toHaveBeenCalled();
    expect(client.getQueryData(queryKeys.places(1, 1))).toBeUndefined();
    stop();
  });

  it('로그인하지 않은 상태에서 로그인하면 비우지 않는다', () => {
    const client = new QueryClient();
    const stop = clearOnSignOut(client);
    client.setQueryData(queryKeys.places(1, 1), { recommendationNo: 1 });
    signInMock();
    expect(client.getQueryData(queryKeys.places(1, 1))).toEqual({ recommendationNo: 1 });
    stop();
  });
});

describe('적어 둔 검색 문장 지우기', () => {
  const A = { sub: 'traveler', email: 'traveler@example.com', name: '여행자' };
  const B = { sub: 'other', email: 'other@example.com', name: '다음 사람' };
  const FLIGHT = '크리스마스 전에 부산에서 오사카';
  const STAY = '난바역 근처 깔끔한 호텔';

  let stop = () => {};
  afterEach(() => stop());

  /** 앱을 연다. 다시 부르면 새로고침한 것과 같다: 메모리의 값은 사라지고 저장소만 남는다 */
  async function open() {
    stop();
    vi.resetModules();
    const [app, auth, lib, mock] = await Promise.all([
      import('./clearOnSignOut'),
      import('@/shared/auth/session'),
      import('@/shared/lib/prompts'),
      import('@/test/mockSession'),
    ]);
    stop = app.clearOnSignOut(new QueryClient());
    return { ...auth, ...lib, ...mock };
  }

  /** 다른 탭에서 로그아웃했다 (이유를 적고 지운다). notify 가 false 면 이 탭은 닫혀 있어 알지 못한다 */
  function signOutElsewhere({ notify = true } = {}) {
    localStorage.setItem('tp.auth.end', 'signed-out');
    localStorage.removeItem('tp.auth');
    if (notify) window.dispatchEvent(new StorageEvent('storage', { key: 'tp.auth' }));
  }

  const stored = () => JSON.stringify({ ...sessionStorage });

  it('직접 로그아웃하거나 탈퇴하면 지운다. 저장소에도 남기지 않는다', async () => {
    const app = await open();
    app.signInMock(A);
    app.prompts.put('flight', FLIGHT);
    app.prompts.put('stay', STAY);

    app.session.end('signed-out');

    expect(app.prompts.get()).toEqual({});
    expect(stored()).not.toContain(FLIGHT);
    expect(stored()).not.toContain(STAY);
  });

  it('다른 탭에서 로그아웃해도 지운다', async () => {
    const app = await open();
    app.signInMock(A);
    app.prompts.put('flight', FLIGHT);

    signOutElsewhere();

    expect(app.prompts.get()).toEqual({});
    expect(stored()).not.toContain(FLIGHT);
  });

  it.each([
    ['expired', false],
    ['expired', true],
    ['revoked', false],
    ['revoked', true],
  ] as const)(
    '로그인이 끝나면(%s, 새로고침 %s) 남긴다. 같은 사람이 다시 로그인하면 이어 쓰고, 다른 사람이 로그인하면 지운다',
    async (reason, reload) => {
      for (const [next, left] of [
        [A, { flight: FLIGHT }],
        [B, {}],
      ] as const) {
        let app = await open();
        app.signInMock(A);
        app.prompts.put('flight', FLIGHT);
        app.session.end(reason);
        if (reload) app = await open();
        expect(app.prompts.get()).toEqual({ flight: FLIGHT });

        app.signInMock(next);

        expect(app.prompts.get()).toEqual(left);
        app.session.end('signed-out');
      }
      expect(stored()).not.toContain(FLIGHT);
    },
  );

  it('로그인하기 전에 적은 문장은 로그인해도 남고, 그때부터 로그인한 사람의 것이다', async () => {
    let app = await open();
    app.prompts.put('flight', FLIGHT);
    app = await open(); // 로그인하기 전에 새로고침해도 남는다
    app.signInMock(A);
    expect(app.prompts.get()).toEqual({ flight: FLIGHT });

    // 만료된 뒤 다른 사람이 로그인하면, 앞 사람이 로그인하기 전에 적은 것도 지운다
    app.session.end('expired');
    app = await open();
    app.signInMock(B);
    expect(app.prompts.get()).toEqual({});
  });

  it('만료된 뒤 로그인하지 않고 고친 문장만 다음 사람의 것이 된다. 고치지 않고 다시 담은 문장은 앞 사람의 것이다', async () => {
    const app = await open();
    app.signInMock(A);
    app.prompts.put('flight', FLIGHT);
    app.prompts.put('stay', STAY);
    app.session.end('expired');

    app.prompts.put('flight', '3월에 김포에서 제주');
    app.prompts.put('stay', STAY); // [검색]을 누르면 고치지 않은 칸도 다시 담는다
    app.signInMock(B);

    expect(app.prompts.get()).toEqual({ flight: '3월에 김포에서 제주' });
  });

  it('탭을 닫아 둔 사이 다른 탭에서 로그아웃했거나 다른 사람이 로그인했으면, 다시 열 때 지운다', async () => {
    let app = await open();
    app.signInMock(A);
    app.prompts.put('flight', FLIGHT);
    signOutElsewhere({ notify: false });
    app = await open();
    expect(app.prompts.get()).toEqual({});

    app.signInMock(A);
    app.prompts.put('flight', FLIGHT);
    app.signInMockElsewhere(B, { notify: false });
    app = await open();
    expect(app.session.get()?.user.email).toBe(B.email);
    expect(app.prompts.get()).toEqual({});
    expect(stored()).not.toContain(FLIGHT);
  });
});
