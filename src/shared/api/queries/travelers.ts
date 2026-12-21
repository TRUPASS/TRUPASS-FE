import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { authMode } from '@/shared/auth/mode';
import { session, useSession } from '@/shared/auth/session';
import { listTravelers, type Traveler, type TravelerList } from '../travelers';
import { queryKeys } from './keys';

/** 본인이 맨 앞이고 나머지는 등록 순(번호 순) — 백엔드 GET /travelers 와 같은 순서 */
const byListOrder = (a: Traveler, b: Traveler) =>
  Number(b.self) - Number(a.self) || a.travelerId - b.travelerId;

/** 내 여행자 목록. 로그인 없이 화면만 볼 때(off)는 묻지 않는다 */
export function useTravelers({ enabled = true }: { enabled?: boolean } = {}) {
  const signedIn = useSession() !== null;
  return useQuery({
    queryKey: queryKeys.travelers,
    queryFn: listTravelers,
    enabled: enabled && authMode !== 'off' && signedIn,
  });
}

/**
 * 저장 · 삭제 응답으로 받아 둔 목록을 고친다. 요청을 시작한 사람(owner)이 지금 로그인한 사람이 아니면 고치지 않는다
 * (그사이 로그아웃 · 다른 계정 로그인이면 앞 사람의 여행자가 다음 사람의 목록에 들어가지 않게).
 * 고치기 전에 진행 중인 목록 조회를 멈춘다: 먼저 보낸 조회가 늦게 와서 고친 목록을 예전 값(지운 여행자 포함)으로 덮지 않게 한다.
 */
export function useEditTravelers() {
  const client = useQueryClient();
  const write = useCallback(
    async (owner: number | undefined, edit: (list: Traveler[]) => Traveler[]) => {
      if (owner === undefined || session.get()?.user.userId !== owner) return;
      await client.cancelQueries({ queryKey: queryKeys.travelers });
      // 멈추기를 기다리는 사이 계정이 바뀌었을 수 있다
      if (session.get()?.user.userId !== owner) return;
      client.setQueryData<TravelerList>(queryKeys.travelers, (prev) =>
        prev ? { ...prev, travelers: edit(prev.travelers).sort(byListOrder) } : prev,
      );
    },
    [client],
  );
  return {
    /** 등록하거나 고친 여행자를 목록에 넣는다 */
    put: useCallback(
      (owner: number | undefined, saved: Traveler) =>
        write(owner, (list) => [...list.filter((t) => t.travelerId !== saved.travelerId), saved]),
      [write],
    ),
    /** 지운 여행자를 목록에서 뺀다 */
    drop: useCallback(
      (owner: number | undefined, travelerId: number) =>
        write(owner, (list) => list.filter((t) => t.travelerId !== travelerId)),
      [write],
    ),
    /** 목록을 서버에서 다시 받는다 */
    refresh: useCallback(
      () => client.invalidateQueries({ queryKey: queryKeys.travelers }),
      [client],
    ),
  };
}
