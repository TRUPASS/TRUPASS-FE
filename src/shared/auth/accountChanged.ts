/** 요청을 시작한 뒤 로그인한 사람이 바뀌었다 (다른 탭에서 로그아웃했거나 다른 계정으로 로그인했다) */
export class AccountChangedError extends Error {
  constructor() {
    super('로그인한 계정이 바뀌었습니다. 화면을 새로 열어 주세요.');
    this.name = 'AccountChangedError';
  }
}
