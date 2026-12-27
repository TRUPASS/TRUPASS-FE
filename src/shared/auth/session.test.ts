import { act, renderHook } from '@testing-library/react';
import {
  accessExpired,
  session,
  sessionFrom,
  sessionOver,
  useSession,
  useSessionEnd,
} from './session';

const USER = { userId: 1, email: 'traveler@example.com', name: '여행자', pictureUrl: null };
const tokens = {
  accessToken: 'a',
  accessTokenExpiresIn: 1800,
  refreshToken: 'r',
  refreshTokenExpiresIn: 1_209_600,
};
const MIN = 60_000;

describe('session', () => {
  it('백엔드가 준 유효 시간(초)으로 만료 시각을 정하고, 만료 30초 전부터 만료로 본다', () => {
    const s = sessionFrom(tokens, USER, 1_000_000);

    expect(s.accessExpiresAt).toBe(1_000_000 + 1_800_000);
    expect(s.refreshExpiresAt).toBe(1_000_000 + 1_209_600_000);
    expect(accessExpired(s, s.accessExpiresAt - 31_000)).toBe(false);
    expect(accessExpired(s, s.accessExpiresAt - 29_000)).toBe(true);
  });

  it('localStorage 에 두고, 로그인 · 로그아웃할 때 다시 그린다', () => {
    const { result } = renderHook(() => useSession());
    expect(result.current).toBeNull();

    act(() => session.set(sessionFrom(tokens, USER)));
    expect(result.current?.user.email).toBe('traveler@example.com');
    expect(JSON.parse(localStorage.getItem('tp.auth') ?? '{}').refreshToken).toBe('r');

    act(() => session.clear());
    expect(result.current).toBeNull();
    expect(localStorage.getItem('tp.auth')).toBeNull();
  });

  it('다른 탭에서 로그아웃하면 이 탭도 따라간다 (storage 이벤트)', () => {
    const { result } = renderHook(() => useSession());
    act(() => session.set(sessionFrom(tokens, USER)));

    act(() => {
      localStorage.removeItem('tp.auth');
      window.dispatchEvent(new StorageEvent('storage', { key: 'tp.auth' }));
    });

    expect(result.current).toBeNull();
  });

  it('refresh token 까지 만료됐거나 형식이 틀린 값은 버린다', async () => {
    localStorage.setItem(
      'tp.auth',
      // 만료 시각을 여유(1분)보다 넉넉히 넘겼다
      JSON.stringify({ ...sessionFrom(tokens, USER, 0), refreshExpiresAt: Date.now() - 5 * MIN }),
    );
    expect(session.reload()).toBeNull();
    expect(localStorage.getItem('tp.auth')).toBeNull();

    localStorage.setItem('tp.auth', '{"accessToken": 1}');
    expect(session.reload()).toBeNull();
  });
});

/** 다른 탭이 저장소를 바꾼 것처럼 storage 이벤트를 보낸다 */
const fromOtherTab = (change: () => void) => {
  change();
  window.dispatchEvent(new StorageEvent('storage', { key: 'tp.auth' }));
};

describe('세션 끝 시각 (sessionExpiresIn)', () => {
  it('응답에 있으면 세션 끝 시각을 저장하고, 없으면(예전 백엔드) 두지 않는다', () => {
    const withEnd = sessionFrom({ ...tokens, sessionExpiresIn: 43_200 }, USER, 1_000_000);
    expect(withEnd.sessionExpiresAt).toBe(1_000_000 + 43_200_000);

    expect('sessionExpiresAt' in sessionFrom(tokens, USER, 1_000_000)).toBe(false);
  });

  it('세션 끝이 없는 예전 저장값도 그대로 읽고, refresh token 만료만으로 끝을 본다', () => {
    const old = sessionFrom(tokens, USER);
    localStorage.setItem('tp.auth', JSON.stringify(old));

    expect(session.reload()).toEqual(old);
    expect(sessionOver(old, old.refreshExpiresAt - 1)).toBe(false);
    expect(sessionOver(old, old.refreshExpiresAt + 5 * MIN)).toBe(true);
    expect(session.live()).toEqual(old);
    expect(session.ended()).toBeNull();
  });

  it('세션 끝이 숫자가 아닌 저장값은 세션 끝만 버리고 로그인 상태는 살린다', () => {
    localStorage.setItem(
      'tp.auth',
      JSON.stringify({ ...sessionFrom(tokens, USER), sessionExpiresAt: 'soon' }),
    );

    const read = session.reload();
    expect(read?.refreshToken).toBe('r');
    expect(read && 'sessionExpiresAt' in read).toBe(false);
  });

  it('refresh token 이 남아 있어도 세션 끝을 넘겼으면 끝난 것으로 본다', () => {
    const s = sessionFrom({ ...tokens, sessionExpiresIn: 600 }, USER, 0);
    expect(sessionOver(s, 600_000 - 1)).toBe(false);
    expect(sessionOver(s, 600_000 + 5 * MIN)).toBe(true);
  });

  it('만료 시각을 막 지난 값은 끊지 않는다: 시계 차이일 수 있으므로 서버의 답을 따른다', () => {
    const s = { ...sessionFrom(tokens, USER), sessionExpiresAt: Date.now() - 1000 };
    session.set(s);

    expect(session.live()).toEqual(s);
    expect(session.reload()).toEqual(s);
    expect(session.ended()).toBeNull();
  });

  it('여유를 넘겼으면 서버에 묻지 않고 만료로 끝낸다', () => {
    session.set({ ...sessionFrom(tokens, USER), sessionExpiresAt: Date.now() - 5 * MIN });

    expect(session.live()).toBeNull();
    expect(session.get()).toBeNull();
    expect(localStorage.getItem('tp.auth')).toBeNull();
    expect(session.ended()).toBe('expired');
  });

  it('메모리의 값이 만료됐어도 다른 탭이 그사이 다시 로그인했으면, 새 로그인을 지우지 않고 따라간다', () => {
    session.set({ ...sessionFrom(tokens, USER), sessionExpiresAt: Date.now() - 5 * MIN });
    // 다른 탭이 새로 로그인했다. storage 이벤트는 아직 이 탭에 오지 않았다
    const fresh = sessionFrom({ ...tokens, refreshToken: 'r2', sessionExpiresIn: 43_200 }, USER);
    localStorage.setItem('tp.auth', JSON.stringify(fresh));

    expect(session.live()).toEqual(fresh);
    expect(JSON.parse(localStorage.getItem('tp.auth') ?? '{}').refreshToken).toBe('r2');
    expect(localStorage.getItem('tp.auth.end')).toBeNull();
    expect(session.ended()).toBeNull();
  });

  it('메모리의 값이 만료됐고 다른 탭이 이미 로그아웃했으면, 그 이유를 따른다', () => {
    session.set({ ...sessionFrom(tokens, USER), sessionExpiresAt: Date.now() - 5 * MIN });
    localStorage.setItem('tp.auth.end', 'signed-out');
    localStorage.removeItem('tp.auth');

    expect(session.live()).toBeNull();
    expect(session.ended()).toBe('signed-out');
  });

  it('저장소에 아무것도 없고 이유도 없으면(저장소를 못 쓰는 환경) 만료로 끝낸다', () => {
    session.set({ ...sessionFrom(tokens, USER), sessionExpiresAt: Date.now() - 5 * MIN });
    localStorage.removeItem('tp.auth');

    expect(session.live()).toBeNull();
    expect(session.ended()).toBe('expired');
  });
});

describe('로그인한 사람의 정보 바꾸기 (setUser)', () => {
  const renamed = { ...USER, name: '새 이름' };
  const stored = () => JSON.parse(localStorage.getItem('tp.auth') ?? '{}');

  it('다른 탭이 토큰을 바꾼 뒤 storage 이벤트가 오기 전이어도 낡은 토큰을 다시 적지 않는다', () => {
    session.set(sessionFrom(tokens, USER));
    localStorage.setItem(
      'tp.auth',
      JSON.stringify(sessionFrom({ ...tokens, refreshToken: 'rotated' }, USER)),
    );

    session.setUser(renamed);

    expect(stored()).toMatchObject({ refreshToken: 'rotated', user: { name: '새 이름' } });
    expect(session.get()?.refreshToken).toBe('rotated');
  });

  it('다른 탭이 다른 계정으로 로그인했으면 storage 이벤트가 오기 전이어도 그 로그인을 덮지 않는다', () => {
    session.set(sessionFrom(tokens, USER));
    const other = sessionFrom({ ...tokens, refreshToken: 'other' }, { ...USER, userId: 2 });
    localStorage.setItem('tp.auth', JSON.stringify(other));

    session.setUser(renamed);

    expect(stored()).toMatchObject({ refreshToken: 'other', user: { userId: 2 } });
    expect(session.get()?.user.userId).toBe(2);
  });
});

describe('로그인 상태가 끝난 이유', () => {
  it('끝낸 이유를 남기고, 화면에 알리고 나면 지운다 (한 번만 알린다)', () => {
    const { result } = renderHook(() => useSessionEnd());
    act(() => session.set(sessionFrom(tokens, USER)));
    expect(result.current).toBeNull();

    act(() => session.end('expired'));
    expect(result.current).toBe('expired');
    expect(session.get()).toBeNull();

    act(() => session.noticed());
    expect(result.current).toBeNull();
  });

  it('이미 끝난 뒤에 온 다른 이유로 덮지 않는다', () => {
    session.set(sessionFrom(tokens, USER));
    session.end('expired');
    session.end('signed-out');

    expect(session.ended()).toBe('expired');
  });

  it('다시 로그인하면 남아 있던 이유는 사라진다', () => {
    session.set(sessionFrom(tokens, USER));
    session.end('revoked');
    session.set(sessionFrom(tokens, USER));

    expect(session.ended()).toBeNull();
    expect(session.lastEnd()).toBeNull();
    expect(localStorage.getItem('tp.auth.end')).toBeNull();
  });

  it('화면에 알린 뒤에도 마지막으로 끝난 이유는 알 수 있다. 저장소를 못 쓰면 이 탭이 본 이유를 따른다', () => {
    session.set(sessionFrom(tokens, USER));
    session.end('expired');
    session.noticed();
    expect(session.ended()).toBeNull();
    expect(session.lastEnd()).toBe('expired');

    session.set(sessionFrom(tokens, USER));
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    onTestFinished(() => getItem.mockRestore());
    session.end('signed-out');
    expect(session.lastEnd()).toBe('signed-out');
    session.noticed();
    expect(session.lastEnd()).toBe('signed-out');

    // 다시 로그인하면 사라진다
    session.set(sessionFrom(tokens, USER));
    expect(session.lastEnd()).toBeNull();
  });

  it('다른 탭에서 로그아웃하면 이 탭은 로그아웃으로 따라간다 (만료가 아니다)', () => {
    session.set(sessionFrom(tokens, USER));

    // 다른 탭의 로그아웃: 이유를 적고 로그인 상태를 지운다
    fromOtherTab(() => {
      localStorage.setItem('tp.auth.end', 'signed-out');
      localStorage.removeItem('tp.auth');
    });

    expect(session.get()).toBeNull();
    expect(session.ended()).toBe('signed-out');
  });

  it('이유 없이 지워졌으면(저장소를 비움 · 이유를 적지 않는 예전 탭) 로그아웃으로 본다', () => {
    session.set(sessionFrom(tokens, USER));

    fromOtherTab(() => localStorage.removeItem('tp.auth'));

    expect(session.ended()).toBe('signed-out');
  });

  it('다른 탭에서 세션이 만료됐으면 이 탭도 만료로 따라간다', () => {
    session.set(sessionFrom(tokens, USER));

    fromOtherTab(() => {
      localStorage.setItem('tp.auth.end', 'expired');
      localStorage.removeItem('tp.auth');
    });

    expect(session.ended()).toBe('expired');
  });

  it('이 탭이 끝낸 이유는 저장소에 적어 다른 탭이 읽게 한다. 지우기 전에 적는다', () => {
    session.set(sessionFrom(tokens, USER));
    const order: string[] = [];
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key,
    ) {
      order.push(`set ${key}`);
    });
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (
      this: Storage,
      key,
    ) {
      order.push(`remove ${key}`);
    });

    session.end('expired');
    setItem.mockRestore();
    removeItem.mockRestore();

    expect(order).toEqual(['set tp.auth.end', 'remove tp.auth']);
  });

  it('저장소에 쓰지 못한 로그인은 다시 읽어도 지우지 않는다. 저장소를 쓰게 되면 저장소를 따른다', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('막힘', 'SecurityError');
    });
    session.set(sessionFrom(tokens, USER));
    expect(session.reload()?.user.userId).toBe(USER.userId);
    expect(session.ended()).toBeNull();
    blocked.mockRestore();

    session.set(sessionFrom(tokens, USER));
    localStorage.removeItem('tp.auth'); // 다른 탭이 로그아웃했다
    expect(session.reload()).toBeNull();
  });

  it('저장소에 쓰지 못한 로그인이어도 그 뒤 다른 탭이 저장소를 바꿨으면 저장소를 따른다', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('가득 참', 'QuotaExceededError');
    });
    session.set(sessionFrom(tokens, USER));
    blocked.mockRestore();

    const other = sessionFrom(
      { ...tokens, refreshToken: 'other' },
      { ...USER, userId: 2, email: 'other@example.com' },
    );
    localStorage.setItem('tp.auth', JSON.stringify(other)); // storage 이벤트는 아직 오지 않았다
    expect(session.get()?.user.userId).toBe(USER.userId);
    expect(session.reload()?.user.userId).toBe(2);
  });

  it('새로 연 탭(새로고침)은 예전에 끝난 세션을 다시 알리지 않는다', async () => {
    session.set(sessionFrom(tokens, USER));
    session.end('expired');
    expect(localStorage.getItem('tp.auth.end')).toBe('expired');

    vi.resetModules();
    const fresh = await import('./session');

    expect(fresh.session.get()).toBeNull();
    expect(fresh.session.ended()).toBeNull();
  });

  it('앱을 열 때 저장된 세션이 이미 끝나 있었으면 만료로 알린다', async () => {
    localStorage.setItem(
      'tp.auth',
      JSON.stringify({ ...sessionFrom(tokens, USER), sessionExpiresAt: Date.now() - 5 * MIN }),
    );

    vi.resetModules();
    const fresh = await import('./session');

    expect(fresh.session.get()).toBeNull();
    expect(fresh.session.ended()).toBe('expired');
    expect(localStorage.getItem('tp.auth')).toBeNull();
  });
});
