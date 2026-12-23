import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { ok } from '@/mocks/fixtures/auth';
import { getPlaceMapInfo } from '@/shared/api/placeMapInfo';
import { AccountChangedError } from '@/shared/auth/accountChanged';
import { signInMock, signInMockElsewhere } from '@/test/mockSession';
import { newQueryClient } from '@/test/render';
import { server } from '@/test/server';
import { usePlaceMapInfo } from './placeMapInfo';

vi.mock('@/shared/auth/mode', () => ({ authMode: 'mock' }));

const KEY = { searchId: 1, versionNo: 1 };
const PATH = '*/searches/:searchId/versions/:versionNo/places/map-info';
const NOTICE = '도보 경로 안내';
const place = (no: number, more: object = {}) => ({
  no,
  rating: 4.5,
  ratingCount: 9214,
  ratingUrl: 'https://maps.google.com/?cid=1',
  walkMinutes: 8,
  walk: '도보 8분',
  distance: '652m',
  ...more,
});
const info = (more: object = {}) => ({
  recommendationNo: 1,
  attribution: 'Google Maps',
  walkNotice: NOTICE,
  places: [place(1)],
  ...more,
});

/** 응답을 정하고 부른 횟수를 센다 */
function answer(result: object | Response) {
  const calls: string[] = [];
  server.use(
    http.get(PATH, ({ request }) => {
      calls.push(request.url);
      return result instanceof Response ? result.clone() : HttpResponse.json(ok(result));
    }),
  );
  return calls;
}

describe('추천 장소의 평점과 도보 시간 읽기 (getPlaceMapInfo)', () => {
  const read = () => getPlaceMapInfo(signInMock().userId, 1, 1);

  it('장소를 번호로 찾게 읽는다', async () => {
    answer(info());
    const got = await read();
    expect(got).toMatchObject({ recommendationNo: 1, attribution: 'Google Maps' });
    expect(got.places.get(1)).toEqual({
      rating: { value: 4.5, count: 9214, url: 'https://maps.google.com/?cid=1' },
      walk: { text: '도보 8분', distance: '652m' },
    });
  });

  it('값이 약속과 다른 장소만 버린다', async () => {
    answer(
      info({
        places: [place(1, { rating: 9 }), null, place(0), place(4, { walk: 8 }), place(5)],
      }),
    );
    expect([...(await read()).places.keys()]).toEqual([5]);
  });

  it('평점만, 도보 시간만 있는 장소를 읽는다', async () => {
    answer(
      info({
        places: [
          place(1, { walk: null, walkMinutes: null, distance: null }),
          place(2, { rating: null, ratingCount: null, ratingUrl: null }),
        ],
      }),
    );
    const { places } = await read();
    expect(places.get(1)).toMatchObject({ rating: { value: 4.5 }, walk: null });
    expect(places.get(2)).toMatchObject({ rating: null, walk: { text: '도보 8분' } });
  });

  it.each([null, ' '])(
    '함께 적을 안내가 없으면(%j) 도보 시간을 쓰지 않는다',
    async (walkNotice) => {
      answer(info({ walkNotice }));
      expect((await read()).places.get(1)).toMatchObject({ rating: { value: 4.5 }, walk: null });
    },
  );

  it.each([null, ' '])('출처가 없으면(%j) 통째로 쓰지 않는다', async (attribution) => {
    answer(info({ attribution }));
    await expect(read()).rejects.toThrow();
  });

  it('그사이 다른 계정으로 바뀌었으면 보내지 않는다', async () => {
    const calls = answer(info());
    const before = signInMock().userId;
    signInMockElsewhere({ sub: 'other', email: 'other@example.com', name: '다른 사람' });
    await expect(getPlaceMapInfo(before, 1, 1)).rejects.toBeInstanceOf(AccountChangedError);
    expect(calls).toEqual([]);
  });
});

describe('추천 하나에 한 번만 부른다 (usePlaceMapInfo)', () => {
  function open(initial: { no?: number; enabled?: boolean } = {}) {
    const owner = signInMock().userId;
    // 앱의 기본값(잠시 뒤 낡음 · 실패하면 한 번 더)이 있어도 훅이 정한 대로 해야 한다
    const client = newQueryClient();
    client.setDefaultOptions({ queries: { staleTime: 0, retry: 1, retryDelay: 0 } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const hook = renderHook(
      ({ no = 1, enabled = true }: { no?: number; enabled?: boolean }) =>
        usePlaceMapInfo(KEY, owner, no, { enabled }),
      { wrapper, initialProps: initial },
    );
    return { client, ...hook };
  }
  /** 창에 다시 초점이 오고 네트워크가 끊겼다 다시 이어진다 */
  async function comeBack() {
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
      await new Promise((r) => setTimeout(r, 50));
    });
  }
  afterEach(() => {
    focusManager.setFocused(undefined);
    onlineManager.setOnline(true);
  });

  it('창에 돌아오거나 다시 연결되거나 다시 그려도 더 부르지 않는다', async () => {
    const calls = answer(info());
    const { result, rerender } = open();
    await waitFor(() => expect(result.current?.places.size).toBe(1));
    await comeBack();
    rerender({ enabled: false });
    rerender({ enabled: true });
    await comeBack();
    expect(calls).toHaveLength(1);
  });

  it('실패해도 다시 부르지 않고 값이 없는 것으로 둔다', async () => {
    const calls = answer(new HttpResponse(null, { status: 500 }));
    const { result } = open();
    await waitFor(() => expect(calls).toHaveLength(1));
    await comeBack();
    expect(calls).toHaveLength(1);
    expect(result.current).toBeUndefined();
  });

  it('보고 있는 추천의 값이 아니면 버린다', async () => {
    const calls = answer(info({ recommendationNo: 2 }));
    const { result, client } = open();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(calls).toHaveLength(1);
    expect(result.current).toBeUndefined();
  });

  it('추천이 바뀌면 새 추천으로 한 번 더 부르고, 그동안 앞 추천의 값을 보여 주지 않는다', async () => {
    const calls = answer(info());
    const { result, rerender } = open();
    await waitFor(() => expect(result.current).toBeDefined());
    answer(info({ recommendationNo: 2, places: [place(3)] }));
    rerender({ no: 2 });
    expect(result.current).toBeUndefined();
    await waitFor(() => expect([...(result.current?.places.keys() ?? [])]).toEqual([3]));
    expect(calls).toHaveLength(1);
  });

  it('화면을 벗어나면 캐시에서 버리고, 브라우저 저장소에도 남기지 않는다', async () => {
    answer(info());
    const { result, unmount, client } = open();
    await waitFor(() => expect(result.current).toBeDefined());
    unmount();
    await waitFor(() => expect(client.getQueryCache().getAll()).toEqual([]));
    const kept = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(kept).not.toContain('652m');
    expect(kept).not.toContain('9214');
  });

  it('켜지 않았으면 부르지 않는다', async () => {
    const calls = answer(info());
    open({ enabled: false });
    await comeBack();
    expect(calls).toEqual([]);
  });
});
