import { useEffect } from 'react';
import { useMe } from '@/shared/api/queries/me';
import { session } from '@/shared/auth/session';

/**
 * 앱을 열 때(그리고 로그인한 사람이 바뀔 때) 저장해 둔 로그인이 아직 유효한지 백엔드에 묻고(GET /users/me) 이름 · 사진 · 닉네임과
 * 회원 정보 입력 여부를 최신으로 맞춘다. 받은 내 정보는 화면(재동의 · 설정)이 함께 쓴다.
 * access token 이 만료됐으면 API 클라이언트가 새 토큰 쌍을 받아 다시 묻고, 세션이 끝났으면(refresh token 만료 · 폐기) 이유를 남기고 로그인 상태를 지운다.
 * 서버에 닿지 못한 경우는 그대로 둔다.
 */
export function SessionSync() {
  const { data } = useMe();
  useEffect(() => {
    // 받는 사이 다른 사람으로 바뀌었으면 그 사람의 정보로 쓰지 않는다
    if (data && session.get()?.user.userId === data.user.userId) {
      session.setUser(data.user, { confirmed: true });
    }
  }, [data]);
  return null;
}
