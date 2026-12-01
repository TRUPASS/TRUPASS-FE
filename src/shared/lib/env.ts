/** 브라우저에 노출되는 공개 환경 변수만 다룬다. 시크릿은 FE 에 두지 않는다. */
export const env = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080',
  useMock: import.meta.env.VITE_USE_MOCK === 'true',
  tossClientKey: import.meta.env.VITE_TOSS_CLIENT_KEY ?? '',
  /** Google 로그인 버튼(Google Identity Services)의 OAuth 클라이언트 ID. 백엔드 GOOGLE_OAUTH_CLIENT_IDS 에 든 값과 같아야 한다. */
  googleClientId: import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '',
} as const;

/**
 * Google 지도(Maps JavaScript API)의 브라우저 키와 지도 ID. 키는 HTTP 리퍼러로 제한한 공개 키다.
 * 키가 없으면 지도 대신 숙소 이름 · 주소와 Google 지도 링크를 보여 준다. 지도 ID 가 없으면 Google 의 시험용 ID 를 쓴다(운영 빌드면 env-guard 가 경고한다).
 * 부를 때마다 읽는다(테스트에서 값을 바꿔 볼 수 있게).
 */
export function mapsEnv() {
  return {
    apiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY?.trim() ?? '',
    mapId: import.meta.env.VITE_GOOGLE_MAPS_MAP_ID?.trim() || 'DEMO_MAP_ID',
  };
}
