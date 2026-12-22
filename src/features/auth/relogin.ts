/**
 * "다시 로그인"으로 로그인 상태를 지울 때 돌아올 화면.
 * 로그인 상태를 지우는 순간 로그인이 필요한 화면(RequireSession)이 로그인 화면으로 보내는데, 그때 이 경로를 돌아올 곳(returnTo)으로 붙인다.
 * 화면을 따로 옮기면 RequireSession 의 이동과 겹쳐 돌아올 곳이 빠질 수 있다. 서버 폐기를 기다리는 동안에도 처음부터 돌아올 곳이 붙어 있다.
 */
let from: string | null = null;

export const relogin = {
  /** 로그인 상태를 지우기 직전에 부른다 */
  start(path: string) {
    from = path;
  },
  /** RequireSession 이 로그인 화면으로 보낼 때 읽는다 */
  from(): string | null {
    return from;
  },
  /** 로그아웃(서버 폐기)을 마쳤다 */
  done() {
    from = null;
  },
};

/** 돌아올 곳을 붙여 로그아웃한다. 로그인 화면으로 옮기는 일은 RequireSession 이 한다 */
export async function signOutToLogin(path: string, logout: () => Promise<void>): Promise<void> {
  relogin.start(path);
  try {
    await logout();
  } finally {
    relogin.done();
  }
}
