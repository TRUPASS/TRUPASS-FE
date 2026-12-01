/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_USE_MOCK?: string;
  /** 토스페이먼츠 클라이언트 키(공개 키). 시크릿 키를 넣지 않는다. */
  readonly VITE_TOSS_CLIENT_KEY?: string;
  /** Google OAuth 클라이언트 ID(공개 값). 비어 있으면 로그인 없이 화면만 이어 본다. */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** Google 지도(Maps JavaScript API) 브라우저 키(공개 값, HTTP 리퍼러 제한). 비어 있으면 지도 대신 링크를 보여 준다. */
  readonly VITE_GOOGLE_MAPS_API_KEY?: string;
  /** Google 지도 지도 ID(고급 마커에 필요). 비어 있으면 DEMO_MAP_ID 를 쓴다. */
  readonly VITE_GOOGLE_MAPS_MAP_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
