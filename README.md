# TRUPASS-FE

Trupass — "말 한 번으로 떠나고, 결제는 서명 한 번" AI 여행 패키지 서비스의 프론트엔드입니다.

> **화면**은 디자인까지 입혀져 있고, 로그인 없이 화면만 볼 때는 예시 데이터로 채워집니다
> (랜딩 → 로그인 → 회원 정보 → 검색 → 결과 → 장소 → 결제 → 내 여행).
> **Google 로그인**은 백엔드와 연동되어 있습니다 (아래 [로그인 (Google)](#로그인-google)).
> 회원 정보 입력 · 약관 재동의 · 검색 · 장소 · 결제 권한 · 탑승객 · 투숙객 · 결제(주문) · 내 여행 · 설정은 백엔드 API 에 붙어 있습니다.
> API 타입은 OpenAPI 스펙에서 생성하고, 백엔드 없이 개발할 때는 MSW Mock 으로 같은 계약을 흉내 냅니다.

## 5분 온보딩

### 1. Node / pnpm 설치

- **Node 26 (Active LTS)** — 버전은 `.nvmrc` 에 고정되어 있습니다.
- **pnpm 12** — 버전은 `package.json` 의 `packageManager` 에 고정되어 있습니다.

```bash
nvm install && nvm use      # .nvmrc 의 Node 26 사용
npm i -g pnpm@12.18.0       # Node 26 에는 corepack 이 기본 포함되지 않습니다
pnpm install
```

### 2. 환경 변수

```bash
cp .env.example .env.local
```

| 키                      | 설명                                                                                                                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_BASE_URL`     | 백엔드(Spring Boot) 주소. 기본 `http://localhost:8080`                                                                                                                                   |
| `VITE_USE_MOCK`         | `true` 면 MSW 가 API 를 가로채 Mock 응답을 돌려줍니다 (로그인 포함)                                                                                                                      |
| `VITE_GOOGLE_CLIENT_ID` | Google 로그인 버튼의 OAuth 클라이언트 ID(공개 값). 백엔드 `GOOGLE_OAUTH_CLIENT_IDS` 와 같은 값. 비우면 로그인 없이 화면만 이어 봅니다                                                    |
| `VITE_TOSS_CLIENT_KEY`  | 토스페이먼츠 **API 개별 연동 클라이언트 키**(공개 키, `test_ck_…`). 카드 등록창을 엽니다. Mock 모드에서 비우면 등록창 없이 마친 것으로 봅니다. **시크릿 키는 절대 FE 에 넣지 않습니다.** |

`VITE_` 로 시작하는 값은 빌드 결과물(브라우저)에 그대로 노출됩니다. 비밀 값은 넣지 마세요.
`pnpm build` 는 환경 변수를 먼저 검사해서, 시크릿(Google client secret `GOCSPX-…`, 토스 시크릿 키 `…_sk_…`)이 들어 있거나
클라이언트 ID 모양이 틀리면 빌드를 멈춥니다 (`config/env-guard.ts`).

### 3. 실행

```bash
pnpm dev
```

http://localhost:5173 을 열면 랜딩부터 결제 완료 · 내 여행까지 디자인된 화면을 눌러 볼 수 있습니다.
이 화면들은 예시 데이터로 그리므로 백엔드와 Mock 설정 없이도 동작합니다.

**Mock 모드** (백엔드 없이 개발) — `.env.local` 에 `VITE_USE_MOCK=true`. Mock 로그인으로 들어가 회원 정보 입력부터 검색 · 결과 · 장소 · 설정까지 이어 볼 수 있습니다. 검색 Mock 시나리오는 아래 [검색 (API)](#검색-api)의 `?mockScenario=` 입니다.

**실서버 모드** — 백엔드를 `http://localhost:8080` 에 띄우고 `.env.local` 에 `VITE_USE_MOCK=false`

> 백엔드에서 `http://localhost:5173` 에 대한 CORS 를 허용해야 합니다.

## 스크립트

| 명령                    | 설명                                                        |
| ----------------------- | ----------------------------------------------------------- |
| `pnpm dev`              | 개발 서버                                                   |
| `pnpm build`            | 타입 체크 + 프로덕션 빌드                                   |
| `pnpm lint`             | ESLint                                                      |
| `pnpm typecheck`        | TypeScript 타입 체크                                        |
| `pnpm test`             | Vitest (watch). CI 에서는 `pnpm test --run`                 |
| `pnpm test:flow`        | 빌드한 앱을 실제 브라우저로 눌러 보는 흐름 검사 (아래 참고) |
| `pnpm format`           | Prettier                                                    |
| `pnpm gen:api`          | `openapi/trupass.yaml` → `src/shared/api/schema.d.ts` 생성  |
| `pnpm gen:api --remote` | `${VITE_API_BASE_URL}/v3/api-docs` (백엔드) → 타입 생성     |

## 화면

| 경로                 | 화면                                                            |
| -------------------- | --------------------------------------------------------------- |
| `/`                  | 랜딩 — 스크롤 소개와 항공 · 숙소 · 체험 문장 입력               |
| `/login`             | 로그인 — Google 계정으로 계속하기                               |
| `/signup`            | 회원 정보 입력 (최초 1회)                                       |
| `/search`            | 새 검색 (로그인 후)                                             |
| `/search/progress`   | 검색 중 — 지구본 위 비행기와 호텔                               |
| `/results`           | 검색 결과 — 항공권과 숙소 조합. `?rev=2` 는 수정 요청 뒤의 결과 |
| `/places`            | 숙소 주변 추천 장소                                             |
| `/pay/mandate`       | 결제 권한 등록 (첫 결제 때 한 번)                               |
| `/pay/checkout`      | 결제 확인                                                       |
| `/pay/processing`    | 결제 진행                                                       |
| `/pay/complete`      | 결제 완료                                                       |
| `/trips`             | 내 여행 — 다가오는 여행의 일정과 지난 여행                      |
| `/trips/:tripId`     | 여행 한 건의 일정과 결제 요약 (`tripId` = `checkoutId`)         |
| `/account/travelers` | 탑승객 · 투숙객(여행자) 관리 — 결제 전에 미리 등록해 둔다       |
| `/account`           | 설정 — 회원 정보 수정 · 여행 혜택 · 알림 수신 · 회원 탈퇴       |
| `/styleguide`        | 디자인 기준 — 색 · 글꼴 · 컴포넌트 · 움직임을 한 장에 모은 문서 |

검색 중 · 검색 결과는 주소에 `?searchId=12&versionNo=1` 이 붙으면 백엔드 검색 API 로 그리고, 없으면 예시 화면입니다. 아래 [검색 (API)](#검색-api).
결제 확인 · 진행 · 완료는 로그인했으면 늘 백엔드 주문 API 로 그립니다. 주소에 번호가 없으면 예시 대신 안내를 보여 줍니다. 아래 [결제 (주문 API)](#결제-주문-api). 내 여행도 로그인했으면 늘 백엔드 API 로 그립니다. 아래 [내 여행 (API)](#내-여행-api).

아래는 디자인 틀 밖의 화면입니다. 예전 API 연동 뼈대(`/chat` · `/packages/:requestId` · `/checkout/:checkoutId` · `/checkout/:checkoutId/approve`)는 지금 흐름(검색 → 장소 → 결제)이 대신해 지웠습니다.

| 경로                | 페이지                                  |
| ------------------- | --------------------------------------- |
| `/payments/success` | 토스 결제 성공 (`toss.ts` 의 성공 주소) |
| `/payments/fail`    | 토스 결제 실패                          |

## 디자인 시스템

- **스타일** — `src/styles/` 의 `tokens.css`(색 · 글자 · 간격 토큰과 바탕 규칙), `components.css`(버튼 · 입력 · 패널 등),
  `screens.css`(화면별 배치)입니다. `src/index.css` 에서 Tailwind 의 `components` 층으로 불러옵니다.
- **적용 범위** — 바탕 규칙(`div` 를 세로 flex 로 두는 것 등)은 `body.tp` 아래에만 걸립니다.
  `DesignLayout` 이 `tp` 를 붙이므로 디자인된 화면에만 적용되고, Tailwind 로 만든 뼈대 페이지(`RootLayout`)에는 영향을 주지 않습니다.
- **클래스** — 디자인된 화면은 Tailwind 유틸리티 대신 디자인 시스템의 클래스(`row`, `g12`, `t-sm`, `btn` …)를 씁니다.
  쓸 수 있는 클래스와 컴포넌트의 모습은 `/styleguide` 에서 볼 수 있습니다.
  - 조건에 따라 붙는 클래스는 `cx()`(`src/shared/lib/cx.ts`)로 잇습니다.
    Prettier 의 Tailwind 플러그인이 `className` 문자열의 앞뒤 공백을 지우기 때문에 `` `sl${on ? ' on' : ''}` `` 처럼 공백에 기대는 문자열은 깨집니다.
  - Tailwind 유틸리티와 이름이 같은 클래스는 Tailwind 쪽이 이깁니다(층 순서). 지금 겹치는 이름은 `grow` 하나이고,
    `src/index.css` 에서 Tailwind 가 이 이름을 만들지 않게 막아 두었습니다. 겹치는 이름이 더 생기면 같은 곳에 더합니다.
- **그림 크기** — Tailwind 의 preflight 가 `img { height: auto }` 를 걸기 때문에 `height` 속성만으로는 높이가 고정되지 않습니다.
  크기를 못 박아야 하는 그림은 CSS 나 `style` 로 높이를 줍니다(예: `AirlineLogo`).
- **공용 컴포넌트** — `src/shared/ui/` 의 `Button`, `Field`(Input · Select), `Check`(Checkbox · Radio · OptionTile),
  `Status`(Status · Tag · Kv · Note), `Steps`, `PageHead`, `Ask`(문장 입력), `Dock`(수정 요청), `Icon`, `Logo`, `BrandMark` 입니다.
- **예시 데이터** — `src/shared/sample/data.ts` 한 곳에 있습니다. API 를 붙이면서 걷어 낼 대상입니다.
  결과 화면의 합계도 지금은 예시 데이터에서 더해서 보여 줍니다. API 를 붙일 때 백엔드가 준 금액으로 바꿉니다(아래 원칙).
- **움직임** — 랜딩의 스크롤 연출은 `src/features/landing/scroll.ts`, 검색 중 화면의 지구본은 `src/features/search/globe.ts`,
  로그인으로 넘어갈 때의 구름 장막은 `src/app/layout/useLeave.ts` 에 있습니다. 움직임 줄이기를 켠 기기에서는 최종 상태만 보여 줍니다.
- **정지 화면** — 주소 끝에 `#still` 을 붙이면 자동 이동과 움직임을 멈춘 화면이 나옵니다. 화면을 찍어 비교할 때 씁니다.
- **로고 · 파비콘** — `scripts/logo/trupass-logo.webp`(팀이 만든 원본)에서 `python3 scripts/logo/make-logo.py` 로 만듭니다
  (Pillow · numpy 필요). 화면의 로고는 `Logo` 컴포넌트를 씁니다.
- **출처** — 사진 · 지도 · 아이콘 · 글꼴 · 회사 마크의 출처와 라이선스는 `public/CREDITS.md` 에 있습니다.

## 화면의 현재 상태

디자인된 화면은 로그인 없이 볼 때 **도쿄 3박 예시 데이터 한 벌**로 그립니다. 어디까지 동작하고 무엇이 아직 모양뿐인지 적어 둡니다.

- **동작하는 것** — 랜딩의 스크롤 움직임과 이용 방법 상자, 문장 입력과 엔터 이동, 회원 정보 폼의 입력과 선택, 지구본,
  결과 화면의 항공권 · 숙소 · 추가 선택과 합계, 수정 요청 독, 결제 단계 이동. 전부 키보드로도 됩니다.
- **적은 문장** — 다음 화면(로그인 · 검색 중 · 결과)의 "적어 둔 문장"에 그대로 나옵니다(`sessionStorage`).
  예시 화면의 검색 결과는 문장과 무관하게 같은 예시 데이터이고, 결과 화면에서 고른 조합도 다음 화면으로 넘어가지 않습니다.
  검색 API 에 붙은 설정(Mock · Google 로그인)에서는 새 검색이 실제로 검색을 시작합니다([검색 (API)](#검색-api)).
  장소 화면부터는 기본 조합(대한항공 KE 703 + 우에노 스테이 인)으로 고정되어 있습니다.
- **모양만 있는 것** — 바깥 사이트로 이어지는 자리(Google 지도에서 열기, 후기 검색), 상단의 `결제 내역` · 알림 · 계정 메뉴,
  모바일 폭의 메뉴 단추, 약관 `[보기]`. 모바일에서 내 여행은 결제 완료 화면의 버튼으로 갑니다.
- **예시에만 있는 것** — 체크인 · 체크아웃 시각, 활동 건수, 할부 정보, 문서마다 적은 메일 발송 시각은 백엔드에 없어 로그인한 화면에는 두지 않습니다([내 여행 (API)](#내-여행-api)).
- **예시에 없는 화면** — 권한 초과, 요금 변동, 재고 마감, 결제 실패 같은 예외는 시안이 없어 기존 컴포넌트(`Note` · `Status`)로 로그인한 결제 화면에만 있습니다([결제 (주문 API)](#결제-주문-api)).

### 가정한 것과 확인이 필요한 것

- 랜딩의 숫자(연동 API 6개, 항공편 23건, 숙소 조합 9가지, 약 30초)는 예시 검색 한 건에서 나온 값입니다.
  실제 수치가 정해지면 `src/shared/sample/data.ts` 의 `STATS` 를 바꿉니다. 화면에도 예시 값이라고 적혀 있습니다.
- 항공권 요금은 **Duffel**, 숙소 요금은 **LiteAPI** 로 조회합니다(`src/shared/ui/searchSources.ts`). 두 곳 모두 **테스트 환경의 요금**이라
  실제 요금과 다를 수 있고, 그 사실을 랜딩 · 새 검색 · 앱 화면의 푸터에 적어 둡니다. 제휴사라고 쓰지 않습니다.
  결과 화면의 출처는 응답에 온 이름이고, 마크가 없는 곳은 받은 이름을 그대로 적습니다(`sourceView`).
- 로그인 없이 보는 예시 데이터는 항공사(대한항공 · 제주항공)와 요금 조회처(트립닷컴 등) · 지도 · 후기 사이트에 실제 회사 이름을 쓴 **예시**입니다.
  편명 · 시각 · 요금 · 평점도 예시 값이고, 예시라는 사실은 앱 화면의 푸터에 적혀 있습니다.
- 숙소와 음식점 이름, 결제 카드 이름은 가상입니다. 미술관 · 명소는 실제 장소이고 거리는 좌표로 계산했습니다.
- 문장 세 개(항공 · 숙소 · 체험)의 질문과 예시 문구는 예시 데이터의 `PROMPTS`, 지구본의 출발 · 도착은 `ROUTE` 에서 정합니다.
  지금은 대한민국 → 일본 고정이고, 확대해 그릴 수 있는 정밀 경계는 동아시아 5개국만 들어 있습니다(`src/assets/geo/world.json`).
- 지도는 실제 화면에서 Google 지도를 쓴다는 전제로 "Google 지도에서 열기" 자리를 두었습니다.
  지금의 지도 그림은 OpenStreetMap 자료로 만든 것이고, 화면의 지도 아래에도 그렇게 적혀 있습니다.
- 장소별 평점 · 후기 수 · 후기 제목은 예시 값이고, 후기 썸네일은 자리를 보여 주는 사진이지 실제 후기 사진이 아닙니다.
- 결제 권한 등록(`/pay/mandate`)은 "미리 서명해 둔 결제 권한"이 있으려면 처음 한 번은 등록해야 해서 첫 결제 직전에 둔 화면입니다.
  로그인 없이 화면만 볼 때는 예시 카드로 그리고, 로그인했으면 등록한 카드로 서버가 만든 권한 증명서(`POST /mandates/signing-options`)를 보여 주고,
  패스키로 서명하면 결제 권한을 등록합니다(`POST /mandates`).
  이미 유효한 결제 권한이 있으면(`GET /mandates/me`) 이 화면을 건너뛰고 결제 확인으로 갑니다. 새 검색 화면의 [결제 권한] 칸도 같은 값을 씁니다.
  결제할 조합 없이(설정 · 새 검색에서) 왔으면 등록한 뒤 결제 확인 대신 새 검색으로 갑니다. 결제 확인에서 한도 · 허용 항목 때문에 막혀 왔으면 유효한 권한이 있어도 건너뛰지 않고 다시 등록하게 합니다(`features/mandate/again.ts`).
- 결제 확인(`/pay/checkout`)의 결제 권한 검증은 로그인했으면 내 결제 권한의 한도 · 허용 항목 · 유효기간으로 대조하고, [권한 보기]로 권한 증명서(`GET /mandates/{mandateId}`)를 펼칩니다.
  대조하는 이번 결제의 금액은 서버가 확정한 초안의 합계입니다. 금액을 확인하기 전에는 한도 줄을 "금액 확인 전"으로 두고 통과했다고 적지 않습니다.
- 결제 권한은 결제수단 관리(`/account/payment-methods`)에서 폐기합니다(`DELETE /mandates/{mandateId}`). 폐기하면 연결된 카드를 삭제할 수 있고, 다음 결제 때 다시 등록합니다.
- Google 로그인 버튼은 실제 구현에서 Google 의 공식 버튼 규격을 따라야 합니다.
- 로고는 팀이 만든 그림(webp)을 벡터로 옮긴 것입니다. 원본 벡터 파일(SVG · AI)이 있으면 그것을 기준으로 바꾸는 편이 낫습니다.

### 피그마

같은 화면이 피그마 파일에 보드(v5)로 올라가 있습니다. 화면 보드는 폭마다 한 장입니다.
보드는 올린 시점의 모습이고 코드와 자동으로 맞춰지지 않으므로, 지금은 이 저장소의 화면이 기준입니다.

| 보드                     | 링크                                                                          |
| ------------------------ | ----------------------------------------------------------------------------- |
| 로고                     | https://www.figma.com/design/zew1dl0LBSUY6N2QHFZmUT/Trupass?node-id=143-2     |
| 디자인 기준              | https://www.figma.com/design/zew1dl0LBSUY6N2QHFZmUT/Trupass?node-id=143-65    |
| 화면 설계 · Desktop 1440 | https://www.figma.com/design/zew1dl0LBSUY6N2QHFZmUT/Trupass?node-id=143-1834  |
| 화면 설계 · Tablet 834   | https://www.figma.com/design/zew1dl0LBSUY6N2QHFZmUT/Trupass?node-id=143-8084  |
| 화면 설계 · Mobile 390   | https://www.figma.com/design/zew1dl0LBSUY6N2QHFZmUT/Trupass?node-id=143-14032 |

## 로그인 (Google)

백엔드(TRUPASS-BE `core`)의 Google 로그인에 맞춰 연동되어 있습니다. 비밀번호는 없고, 처음 로그인하면 그 자리에서 가입됩니다.

- 상단 · 푸터의 로그인 버튼은 `/login` 으로 이동합니다. 이전 조건이 남아 있어도 일반 안내를 보여 주고, 로그인 후 새 검색 입력 화면으로 갑니다.
- 랜딩의 질문 작성을 마치면 `/login?from=search` 로 이동합니다. 입력한 조건을 보여 주고, 로그인 후 바로 검색합니다. 신규 가입은 회원 정보 입력 화면에도 이 경로를 전달합니다.
- 검색 경로로 들어와도 저장된 조건이 없으면 일반 로그인 흐름을 사용합니다.
- 세션이 끝나 로그인 화면으로 왔으면(`/login?returnTo=…`) 이유를 한 줄로 알리고, 로그인 후 보던 화면으로 돌아갑니다(아래 [토큰과 로그인 상태](#토큰과-로그인-상태)).

```
로그인 화면 ── Google 로그인 버튼(Google Identity Services) ──▶ ID 토큰
            ── POST /auth/google {idToken} ──▶ access token(30분) + refresh token(쓰지 않으면 3시간) + 세션 끝(로그인한 때부터 12시간) + user + newUser
user.profileCompleted = false → 회원 정보 입력(/signup) ── PUT /users/me/profile ──▶ 검색
user.profileCompleted = true  → 돌아갈 경로(returnTo)가 있으면 그 화면, 랜딩에서 적어 둔 문장이 있으면 그 문장으로 검색 시작(/search?start=1), 없으면 새 검색(/search)
```

회원 정보 입력으로 보낼지는 `newUser` 가 아니라 `user.profileCompleted` 로 정합니다(`GET /users/me` 도 같은 모양). `newUser` 는 처음 로그인한 한 번만 `true` 라서, 가입만 하고 입력을 마치지 않고 나간 사람을 놓칩니다.

### 로그인 방식 (환경 변수로 정해진다)

| 설정                         | 로그인 버튼                        | 쓰임                                            |
| ---------------------------- | ---------------------------------- | ----------------------------------------------- |
| `VITE_GOOGLE_CLIENT_ID` 있음 | Google 의 공식 버튼(iframe)        | 실제 백엔드와 연동                              |
| `VITE_USE_MOCK=true`         | 디자인의 버튼 → Mock API(MSW)      | 백엔드 없이 개발. 계정은 `traveler@example.com` |
| 둘 다 없음                   | 디자인의 버튼 → 회원 정보 입력으로 | 로그인 없이 화면만 확인 (지금 Vercel 배포)      |

`VITE_USE_MOCK=true` 가 먼저입니다. Mock 모드에서 처음 로그인하면 가입한 것으로, 그다음부터는 이미 가입한 계정으로 동작합니다(브라우저 저장소에 기억. 개발자 도구에서 `tp.mock.users` 를 지우면 처음으로 돌아갑니다).

### 실제 백엔드와 연결하기

TRUPASS 용 OAuth 2.0 클라이언트(웹 애플리케이션)는 발급되어 있습니다. 클라이언트 ID 는 팀 비밀 저장소에서 받습니다.

1. Google Cloud Console → API 및 서비스 → 사용자 인증 정보 → 그 클라이언트의 **승인된 JavaScript 원본**에 FE 주소를 모두 넣습니다:
   `http://localhost:5173`, `https://trupass.online`, `https://www.trupass.online`.
   **승인된 리디렉션 URI 는 비워 둬도 됩니다** (팝업으로 ID 토큰만 받는 방식이라 쓰지 않습니다).
   Google 은 원본을 정확히 맞춰 보므로 매번 주소가 바뀌는 Vercel 미리보기 주소에서는 버튼이 동작하지 않습니다.
   원본을 바꾼 뒤 반영되기까지 몇 분 걸릴 수 있습니다.
2. **OAuth 동의 화면**이 "테스트" 상태면 **테스트 사용자로 등록한 Google 계정만** 로그인됩니다. 팀원 계정을 등록하거나, 공개할 때 "프로덕션으로 게시"합니다.
3. FE `.env.local`: `VITE_GOOGLE_CLIENT_ID=<클라이언트 ID>`, `VITE_API_BASE_URL=http://localhost:8080`, `VITE_USE_MOCK=false` (Vercel 은 아래 [배포](#배포-vercel))
4. 백엔드: `GOOGLE_OAUTH_CLIENT_IDS=<같은 클라이언트 ID>`, 운영에서는 `TRUPASS_CORS_ALLOWED_ORIGINS` 에 FE 주소를 넣습니다(로컬은 `http://localhost:5173` 이 기본으로 열려 있습니다).

> **client secret 은 FE · 백엔드 어디에도 쓰지 않습니다.** 이 방식은 브라우저가 Google 에서 받은 ID 토큰을 백엔드가 클라이언트 ID 로 검증할 뿐이라 secret 이 필요 없습니다.
> secret 은 팀 비밀 저장소에만 두고, `.env`, Vercel 환경 변수, 저장소, 이슈 · PR 에 올리지 않습니다. 잘못 올렸다면 Console 에서 새로 발급(교체)합니다.

로그인이 안 될 때:

| 증상                                              | 원인                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Google 창에 `origin_mismatch` / 버튼 대신 오류    | 지금 주소가 승인된 JavaScript 원본에 없음 (`www` 유무 · 포트까지 같아야 함)          |
| Google 창에 "액세스 차단됨: 앱이 테스트 중"       | OAuth 동의 화면 테스트 사용자에 그 계정이 없음                                       |
| 계정을 고른 뒤 "서버에 연결하지 못했습니다"       | `VITE_API_BASE_URL` 이 틀렸거나, 백엔드가 꺼져 있거나, 백엔드 CORS 에 FE 주소가 없음 |
| "Google 계정을 확인하지 못했습니다" (`AUTH401_1`) | 백엔드 `GOOGLE_OAUTH_CLIENT_IDS` 가 FE 의 클라이언트 ID 와 다름                      |
| "서버에 로그인 설정이 없습니다" (`AUTH500_1`)     | 백엔드에 `GOOGLE_OAUTH_CLIENT_IDS` 가 비어 있음                                      |

### 토큰과 로그인 상태

- 토큰 쌍과 사용자는 `localStorage` 의 `tp.auth` 에 둡니다 (`src/shared/auth/session.ts`). 탭을 닫았다 열어도 로그인이 이어지고, 다른 탭의 로그인 · 로그아웃을 따라갑니다.
- API 호출(`apiClient`)은 `Authorization: Bearer {accessToken}` 을 자동으로 붙입니다 (`src/shared/auth/authFetch.ts`).
  access token 이 만료되면(또는 401 을 받으면) `POST /auth/refresh` 로 새 쌍을 받아 같은 요청을 한 번 더 보냅니다.
  refresh token 은 한 번만 쓸 수 있어서(다시 쓰면 백엔드가 그 사람의 토큰을 모두 폐기한다) 동시에 여러 요청이 만료돼도 한 번만 바꾸고, 다른 탭과는 Web Locks 로 차례를 맞춥니다.
- 개인 정보를 보내거나 계정을 바꾸는 요청(회원 정보 저장 · 탈퇴 · 여행자)은 `authFetchAs(userId)` 로 시작한 사람에게 묶습니다. 토큰을 고르는 때 로그인한 사람이 다르면 보내지 않고 `AccountChangedError` 를 던집니다.
- 세션에는 끝이 있습니다. 토큰을 쓰지 않은 채 refresh token 수명이 지나거나, 토큰을 바꿔 왔어도 로그인한 때부터 정해진 시간(`sessionExpiresIn`, 세션 끝까지 남은 초)이 지나면 다시 로그인해야 합니다.
  `sessionExpiresIn` 은 로그인 · 토큰 재발급 응답에서 받아 끝나는 시각으로 저장합니다. 이 값을 주지 않는 백엔드나 예전에 저장한 값에는 없을 수 있고, 그때는 refresh token 만료 시각만 봅니다.
- 로그인 상태가 끝난 이유를 구분합니다 (`SessionEnd`).
  - `expired` — `POST /auth/refresh` 가 401 `AUTH401_4` 로 답했거나, 저장해 둔 끝 시각이 1분 넘게 지났을 때(요청을 보내지 않고 끝낸다. 1분 안쪽은 시계 오차일 수 있어 서버에 묻는다).
  - `revoked` — 그 밖의 401 (`AUTH401_3`: 모르는 · 폐기된 · 이미 쓴 refresh token).
  - `signed-out` — 직접 로그아웃했거나 다른 탭에서 로그아웃했을 때.
  - 네트워크 오류나 5xx 로 토큰을 바꾸지 못한 것은 끝난 것이 아니라서 로그인 상태를 그대로 둡니다.
- 이유는 `tp.auth` 를 지우기 전에 `localStorage` 의 `tp.auth.end` 에 적어 두어 다른 탭도 같은 이유로 끝납니다.
- `expired` · `revoked` 로 끝났고 보던 화면이 로그인해야 내용이 나오는 화면(주소에 검색 번호가 있는 검색 중 · 결과 · 장소)이면 `/login?returnTo=<보던 경로>` 로 보냅니다 (`src/features/auth/SessionEndGate.tsx`, 두 레이아웃 안쪽에 둔다).
  로그인 화면은 이유를 한 줄로 한 번만 알리고(새로고침하거나 다시 열면 뜨지 않는다), 로그인하면 보던 경로로 돌아갑니다. 랜딩처럼 로그인 없이 보는 화면에서는 내보내지 않고, 다음에 로그인 화면을 열 때 알립니다. 로그아웃(`signed-out`)에는 안내가 없습니다.
  `returnTo` 는 앱 안의 경로만 받습니다(`/` 로 시작, `//` · `/\` · 스킴 · 로그인 · 회원 정보 입력 화면 제외. `src/features/auth/next.ts` 의 `safeReturnTo`). 처음 가입하는 계정은 지금처럼 회원 정보 입력을 거칩니다.
- 앱을 열 때 `GET /users/me` 로 로그인이 유효한지 확인하고 이름 · 사진을 최신으로 맞춥니다 (`src/app/SessionSync.tsx`).
- 로그아웃은 상단 바의 계정 메뉴(모바일은 메뉴 단추), 회원 정보 입력 화면의 [로그아웃], 랜딩 푸터(로그인한 상태면 [로그인] 자리가 같은 모양의 [로그아웃]이 됩니다)에 있습니다. `POST /auth/logout` 으로 refresh token 을 폐기합니다.
  백엔드는 그 refresh token 이 속한 세션의 토큰을 모두 폐기합니다(같은 토큰으로 진행 중이던 재발급이 받은 새 토큰 포함, 다른 기기의 세션은 남음).
  - 로그아웃을 누르면 이 기기의 로그인 상태를 바로 지우고, 진행 중인 재발급의 결과는 버립니다(새 토큰을 저장하지 않음). 그 응답이 `AUTH401_3` 이어도 이미 로그아웃한 것으로 보고 안내를 띄우지 않습니다.
  - `POST /auth/logout` 은 진행 중인 재발급(다른 탭 포함, Web Locks)이 끝난 뒤에 보냅니다(`afterRefresh`, 각각 10초까지만 기다리고 `keepalive` 로 보냄). 로그아웃이 먼저 서버에 닿고 같은 토큰의 재발급이 뒤따르면 백엔드가 탈취로 보고 다른 기기의 세션까지 폐기하기 때문입니다. 이미 재발급에 쓴 토큰을 보내도 백엔드가 세션째 폐기합니다.
  - 로그인이 필요한 화면(설정 · 여행자 · 결제수단 · 패스키 · 회원 정보 입력 등)에서 로그아웃하면 랜딩으로 옮긴 화면을 먼저 그린 뒤(`flushSync`) 로그인 상태를 지웁니다. 미뤄 그리는 사이 상태가 먼저 지워지면 그 화면이 로그인 화면으로 보냈습니다.
- 로그인하지 않고 열면 막는 화면은 지금 회원 정보 입력, 설정(`/account`), 탑승객 · 투숙객(`/account/travelers`), 결제수단 관리(`/account/payment-methods`), 패스키 관리(`/account/passkeys`), 결제 권한 등록(`/pay/mandate`), 결제 확인 · 진행 · 완료(`/pay/checkout` · `/pay/processing` · `/pay/complete`), 내 여행(`/trips` · `/trips/:tripId`)입니다(`RequireSession`). 검색은 화면을 막지 않고, 로그인 전에 검색을 시작하면 적은 문장을 남겨 둔 채 로그인으로 보냅니다(아래 [검색 (API)](#검색-api)). 결제 화면과 내 여행은 세션이 만료됐을 때도, 로그인하지 않은 채 주소를 바로 열었을 때도 그 주소(`returnTo`)를 달고 로그인으로 보내, 로그인한 뒤 진행 중인 결제를 이어서 보게 합니다(`needsLogin`).

### 회원 정보 입력 (`PUT /users/me/profile`)

- **저장**: 닉네임(앞뒤 공백을 지우고 2~12자, 제어 문자 불가) · 출생 연도(1900년 ~ 올해) · 성별(`FEMALE` · `MALE`, "선택 안 함"은 `null`) · 관심사(0~3개, `FOOD` 등 enum 이름) · 약관(필수 두 개는 `true`)을 보냅니다.
  보내기 전에 백엔드와 같은 규칙 · 문구로 확인하고, 서버가 거절하면 `COMMON400_1` 의 `result`(`{"칸 경로": "메시지"}`)를 그 칸 아래에, `USER400_1` 은 출생 연도 칸 아래에 그대로 보여 줍니다.
  처음 열 때 닉네임만 Google 계정의 이름으로 채우고, 출생 연도 · 관심사는 비우며 약관은 직접 체크하게 둡니다(로그인 없이 화면만 볼 때는 디자인의 예시 값). 약관 옆에는 `GET /terms` 의 판(`v1`)을 적습니다. 판을 받기 전이거나 받지 못했으면 약관을 체크할 수 없고(다시 시도를 둡니다), 저장 직전에 판이 바뀌었으면 보내지 않고 새 판을 보여 준 뒤 다시 동의하게 합니다.
- **저장한 뒤**: 응답(`Me`, `profileCompleted: true`)으로 로그인 상태와 받아 둔 내 정보를 바꾸고 다음 화면(보던 경로 → 적어 둔 문장의 검색 → 새 검색)으로 갑니다.
  넘기는 일은 회원 정보 입력 화면 한 곳에서만 합니다(폼과 화면이 함께 옮기면 `/search?start=1` 이 두 번 열려 검색이 두 번 시작될 수 있습니다). 저장을 기다리는 사이 화면을 떠났거나 계정이 바뀌었으면 옮기지 않습니다.
- **막는 화면**: 회원 정보 입력 전이면 검색 · 결제 · 내 여행 · 계정 화면을 회원 정보 입력으로 보냅니다(`DesignLayout`). 랜딩 · 로그인 · 디자인 기준은 그대로 둡니다.
  기기에 남은 값은 낡았을 수 있어(다른 기기에서 입력을 마쳤을 수 있다) 이 탭에서 서버로 확인한 값(로그인 응답 · `GET /users/me` · 저장 응답)일 때만 막습니다(`session.confirmed()`). 이미 입력을 마친 사람이 `/signup` 을 열면 다음 화면으로 보냅니다.
- 화면에 부르는 이름은 닉네임이 먼저이고, 없으면 Google 계정의 이름입니다. 입력한 관심사 · 연령대는 백엔드가 AI 조합 추천과 장소 추천에 씁니다(FE 는 저장만 합니다).

### 약관 재동의

- `GET /users/me`(로그인 응답 `user` 도 같음)의 `agreements.outdated` 는 지금 판이 아닌 판에 동의한 약관, `reconsentRequired` 는 회원 정보 입력을 마친 회원의 필수 약관 중 하나라도 `outdated` 면 `true` 입니다. 약관마다 지금 판은 `GET /terms`(`[{type, required, version}]`)이고 회원 정보 입력 · 재동의 화면의 약관 옆에 적습니다.
- `reconsentRequired` 가 `true` 면 앱에 들어올 때(로그인 · 회원 정보 입력 화면 제외) 닫을 수 없는 재동의 창을 띄웁니다(`src/features/profile/ReconsentGate.tsx`). 동의하거나 로그아웃합니다.
  창을 열 때마다 `GET /terms` 를 새로 받고, 받기 전에는 체크도 동의도 받지 않습니다(체크는 그때 보인 판에만 유효해서, 화면의 판이 바뀌면 풀립니다). 동의하면 `PUT /users/me/profile` 에 저장 직전의 `Me` 의 닉네임 · 출생 연도 · 성별 · 관심사를 그대로 넣고 약관을 `true` 로 보냅니다. 응답의 `reconsentRequired` 가 `false` 가 되면 창이 닫힙니다.
- 앱을 쓰는 사이 필수 약관이 바뀌었으면 설정의 저장(회원 정보 · 마케팅 수신)은 보내지 않고 재동의 창부터 띄웁니다. 재동의 창도 저장 직전에 `GET /terms` 로 판을 다시 확인해, 화면에 보인 판과 다르면 새 판을 보여 주고 다시 체크하게 합니다.
- 마케팅(선택)도 지난 판이면 창에서 체크하지 않은 채 함께 묻습니다. 보지 않은 새 판에 동의한 것으로 적지 않기 위해서이고, 체크하지 않으면 수신이 해제된다고 알립니다. 마케팅만 지난 판이면 창을 띄우지 않고 설정의 마케팅 수신 옆에 "새 약관 동의 필요"만 표시합니다.
- 지금 판은 모두 `v1` 이라 실제로 재동의가 뜨는 회원은 없습니다. 확인하려면 로컬 DB 에서 `UPDATE user_agreements SET version='v0' WHERE terms_type='TERMS_OF_SERVICE';` 를 실행합니다. Mock 에서는 `mockDb.setAgreementVersion(userId, 'TERMS_OF_SERVICE', 'v0')` 입니다.

### 설정 (`/account`)

계정 메뉴의 [설정]으로 옵니다. 여행자 · 결제수단 · 패스키 화면으로 가는 줄과 아래 세 패널을 둡니다(`src/features/account/`).

- **회원 정보 수정**: 회원 정보 입력 폼(`ProfileForm`)을 약관 칸 없이 그대로 쓰고 `PUT /users/me/profile` 로 전체를 다시 보냅니다. 약관은 지금 동의를 그대로 보내되, 마케팅 약관이 지난 판이면 수신 동의를 이어 보내지 않습니다(보내면 보지 않은 새 판에 동의한 것으로 기록되므로, 그 경우 미리 알립니다).
- **저장 순서**: 회원 정보 입력 · 수정 · 마케팅 수신 · 재동의의 `PUT /users/me/profile` 은 한 줄로 차례대로 보내고(mutation scope), 본문은 저장 직전에 `GET /users/me` 로 받은 최신 값으로 만듭니다. 어느 쪽이든 저장 중이면 설정의 두 패널을 잠그고, 폼은 저장 중에 칸을 잠급니다.
- **여행 혜택 · 알림 수신**: 같은 API 에 `agreements.marketing` 만 바꿔 보냅니다. 켜 있으면 `agreements.marketingAgreedAt`(지금 유지 중인 동의 시각)을 보입니다. 마케팅 약관이 지난 판이면 "새 약관 동의 필요"와 [새 약관에 동의]를 둡니다. 체크 상태는 서버 응답으로만 바뀝니다.
- **회원 탈퇴(`DELETE /users/me`)**: "여행자(여권) 정보와 패스키가 함께 삭제된다"는 확인을 받은 뒤, 패스키가 있으면 기존 재확인 흐름(`withStepUp`: `POST /step-up/options {action: "USER_WITHDRAW"}` → 패스키 → `POST /step-up/verify`)으로 받은 토큰을 `X-Step-Up-Token` 에 싣습니다.
  패스키가 없으면 헤더 없이 보냅니다(목록이 낡아 재확인에서 `PASSKEY403_1` 이 오면 헤더 없이 다시 보냅니다). 보내기 직전마다 탈퇴를 시작한 계정인지 확인해, 그사이 다른 탭에서 다른 계정으로 로그인했으면 보내지 않습니다. Google 로그인한 지 10분이 지났으면 `PASSKEY403_6` 이고 [다시 로그인](돌아올 곳 `/account`)을 보입니다. 헤더가 없거나(`PASSKEY403_2`) 토큰이 만료됐거나 이미 썼으면(`PASSKEY403_3`) 재확인부터 다시 하라고 합니다(패스키 창을 저절로 다시 띄우지 않습니다).
  성공하면 첫 화면으로 옮긴 뒤 이 기기의 로그인 상태를 지웁니다. 이동을 `flushSync` 로 바로 그려, 지우는 순간 이 화면(`RequireSession`)이 로그인 화면으로 보내지 않게 합니다. 탈퇴한 회원의 남은 access token 은 `USER401_1`(401)이라 기존 처리(재발급 실패 → 로그아웃)를 따릅니다.

## 탑승객 · 투숙객 (여행자 API)

결제 확인 화면의 [탑승객 · 투숙객]과 설정의 `/account/travelers` 가 같은 목록 · 편집(`src/features/travelers/TravelerManager.tsx`)을 씁니다. 결제 확인 화면에서는 창(`Modal`)으로 띄웁니다. 패스키 재확인은 없습니다.

```
GET    /travelers                      { maxCount, travelers[] }  본인이 맨 앞, 나머지는 등록 순
POST   /travelers                      등록(201). 여권은 함께 보내도 되고 나중에 넣어도 된다
PUT    /travelers/{id}                 기본 정보 전체 수정 (여권은 바뀌지 않는다)
PUT    /travelers/{id}/passport        여권 넣기 · 바꾸기
DELETE /travelers/{id}/passport        여권 지우기 (이미 없어도 성공)
DELETE /travelers/{id}                 여행자 삭제
```

- **칸 규칙**(보내기 전에 같은 규칙 · 문구로 확인): 영문 성 · 이름은 여권에 적힌 대로 영문 · 공백 · 하이픈, 각 40자 이하(서버가 대문자로 바꾼다). 한글 이름은 선택, 20자 이하(비우면 null). 생년월일은 1900-01-01 ~ 오늘(한국 날짜). 성별은 여권의 성별(필수). 국적 · 발급 국가는 ISO 3166-1 alpha-2 두 글자이고, 고르는 칸의 목록은 백엔드 검증과 같은 249개(`countries.ts`, 기본 `KR`)입니다. 여권번호는 영문 · 숫자 6~20자, 만료일 당일까지 유효합니다.
- **여권 표시**: 여권번호 전체는 다시 내려오지 않습니다. 화면에는 `passport.numberMasked` 만 보이고, `passport` 가 있으면 "여권 정보 입력됨", 없으면 "여권 정보 없음"입니다.
- **수정**: 기본 정보와 여권을 따로 저장합니다. 여권번호 칸은 비워 두고 가린 번호를 예시 글로 보입니다. 기본 정보가 바뀌었으면 `PUT /travelers/{id}`, 여권을 새로 적었으면 `PUT …/passport` 만 보냅니다.
- **에러**: 칸 오류(`COMMON400_1`)는 `result` 의 칸 경로(`passport.number` 등) 아래에 서버 문구를, `TRAVELER400_1` 은 생년월일, `TRAVELER400_2` 는 만료일 칸에 둡니다. 본인 중복(`TRAVELER409_1`)은 "기존 본인을 먼저 본인 아님으로 고쳐 주세요"라고 안내합니다. 인원이 차면(`travelers.length >= maxCount`) [여행자 추가]를 막고, 넘겨서 보냈으면(`TRAVELER409_2`) 안내 후 목록을 다시 불러옵니다. 없거나 남의 여행자(`TRAVELER404_1`)도 목록을 다시 불러옵니다.
- **결제 확인에서 고르기**: 장소 → 결제 권한 → 결제 확인으로 검색 번호(`?searchId=…&versionNo=…`)를 이어 주고, 그 검색의 성인 수(`GET /searches/{id}/versions/{n}` 의 `adultCount`)만큼 고릅니다. 처음에는 본인이 골라져 있고, 다 고르면 나머지는 잠깁니다. 고른 여행자는 화면의 상태로만 둡니다. 고른 여행자의 번호(`travelerIds`)로 주문 초안을 만들고, 인원이 모자라거나 여권 정보가 없는 사람이 있으면 [결제 금액 확인]을 막고 이유를 적습니다.
- 여행자 · 여권 정보는 저장소(`localStorage` · `sessionStorage`) · console · 분석에 남기지 않습니다. Mock 도 메모리에만 둡니다.

## 결제 (주문 API)

로그인한 사람의 결제 확인 · 진행 · 완료는 백엔드 주문 API(`src/shared/api/checkout.ts`)로 그립니다. 돈은 승인한 뒤에만 움직입니다. 로그인 없이 화면만 볼 때(off)는 시안 그대로의 예시 흐름입니다.

| 순서 | 화면 · 버튼                            | API                                 |
| ---- | -------------------------------------- | ----------------------------------- |
| 1    | 결제 확인 — [결제 금액 확인]           | `POST /checkouts` (초안, 금액 확정) |
| 2    | 결제 확인 — [패스키로 승인하고 결제]   | `POST /checkouts/{id}/approve`      |
| 3    | 결제 진행 (1.5초마다 다시 읽음) · 완료 | `GET /checkouts/{id}`               |

- **주소**: `/pay/checkout?searchId=…&versionNo=…` → `/pay/processing?checkoutId=…&searchId=…&versionNo=…` → `/pay/complete?checkoutId=…`. 번호만 싣고, 여행자 · 여권 · 재확인 토큰은 주소 · 저장소 · 로그에 남기지 않습니다.
- **금액**: 주문에는 항공권과 숙소만 들어갑니다. 초안 전에는 검색할 때의 금액을 "검색할 때 금액"이라고 적고, 합계를 결제 금액이라고 보여 주지 않습니다. 초안이 오면 서버가 확정한 항목별 금액 · 합계 · 카드 · 승인 마감을 보여 주고, 그 뒤에만 승인할 수 있습니다. 판매자 금액이 달라졌으면(`priceChanged`) 바뀐 항목을 알립니다.
- **초안**: 다시 조회할 수 없어 쿼리 캐시(메모리)에만 둡니다. 패스키 창을 닫았거나 실패하면 그대로 두고 다시 승인하게 하고, 여행자 · 조합이 바뀌었거나 견적이 만료되면 버립니다. 초안을 받은 뒤 고른 조합을 다시 읽어, 다른 탭에서 바뀌었거나 다시 읽지 못했으면 승인하게 두지 않습니다. 저절로 다시 만들지 않습니다(`useCheckoutFlow`).
- **승인 응답을 받지 못하면** 다시 보내지 않고 `GET /checkouts/{id}` 부터 읽습니다. `DRAFT` 면 다시 승인할 수 있고, 아니면 진행 화면으로 갑니다. 상태도 읽지 못하면 승인 버튼 대신 [주문 상태 확인]만 둡니다. 승인을 보내며 주소에 `checkoutId` 를 적어 두므로, 응답을 기다리다 새로고침해도 새 주문을 만들기 전에 그 주문부터 확인합니다. 앞서 받아 둔 상태는 믿지 않고, 새로 읽어 승인 전인 것을 확인한 뒤에만 결제 확인을 엽니다.
- **여권**: 해외 여행이 끝나기 전에 만료되는 여권이 있으면 초안을 만들지 못합니다(`CHECKOUT400_4`). 입국일부터 6개월 안에 만료되면(`travelers[].passportExpiresSoon`) 그 여행자 옆에 알리고 결제는 막지 않습니다.
- **진행 화면**: 조회가 실패해도 결제가 실패한 것이 아니므로 받아 둔 상태를 그대로 두고 계속 읽습니다(완료 화면도 같습니다). 상품 이름은 응답에 없어 초안에서 `merchantId` 로 맞추고, 새로고침해 초안이 없으면 "판매자 A"처럼 적습니다. 되돌린 주문(`COMPENSATED`)은 이유(`failureCode`)와 검색 결과로 가는 길을, 운영자 확인(`NEEDS_MANUAL_REVIEW`)은 확인하고 있다는 사실만 알립니다.
- **에러 코드별 안내**: `src/features/pay/messages.ts` 에 한 곳으로 모아 두었습니다. 없는 코드는 서버 문구를 그대로 보여 줍니다. 항공권 요금은 검색하고 15~30분이면 만료되므로(`MERCHANT404_1`) 다시 검색하게 결과 화면으로 보냅니다.
- **Mock 시나리오**: 결제 확인 주소에 `&mockScenario=` 를 붙이고 [결제 금액 확인]을 누릅니다. `payPriceChanged`(금액 변경) · `paySoldOut`(품절) · `payFareExpired`(요금 만료) · `payNotBookable`(앱에서 예약할 수 없는 상품) · `payQuoteShort`(20초 뒤 만료) · `payDeclined`(카드 거절로 되돌림) · `payRolledBack`(마지막 확정이 실패해 되돌림) · `payReview`(운영자 확인) · `payCanceledLater`(완료된 뒤 결제가 취소돼 내 여행에 확인 중으로 남음).

## 내 여행 (API)

로그인한 사람의 내 여행과 결제 완료의 예약 내역은 백엔드 여행 API(`src/shared/api/trips.ts`)로 그립니다. 예약이 끝난 주문만 나오고, 여행 번호는 주문 번호(`checkoutId`)와 같습니다. 로그인 없이 화면만 볼 때(off)는 예시 여행 한 건입니다.

- **`GET /trips`** — 다가오는 여행(여행 중 포함, 출발이 빠른 순)과 지난 여행(최근 순). `/trips` 는 첫 번째 다가오는 여행을 일정까지 펼치고 나머지는 한 줄로 요약합니다. 줄을 누르면 `/trips/:tripId` 에서 같은 모양으로 봅니다.
- **`GET /trips/{tripId}`** — 일정(`schedule`)은 날짜와 종류만 오고, 자세한 값은 `flight` · `stay` · `places` 에서 읽습니다. 없는 여행 · 남의 여행 · 예약이 끝나지 않은 주문은 `TRIP404_1` 입니다.
- **시각**: 항공 시각은 공항 현지 시각이고 시간대가 없습니다. `new Date()` 로 바꾸지 않고 문자열에서 그대로 읽습니다(`tripView.ts`). 체크인 · 체크아웃은 날짜만 있습니다. 남은 날과 여행 중인지는 서버가 한국 날짜로 센 값을 그대로 씁니다.
- **확인 중**: 완료된 뒤 결제가 결제사에서 취소되면 `UNDER_REVIEW` 로 옵니다. "예약 확정" 대신 "확인 중"이라고 적고 운영자가 확인하고 있다고 알립니다. 서버에서 확정으로 돌아가지 않는 상태라, 목록과 상세 가운데 한쪽이라도 확인 중이면 받은 순서와 관계없이 확인 중으로 봅니다(`useTripSummary`).
- **추천 장소**: 그 여행을 찾은 검색의 `/places?searchId=…&versionNo=…` 로 갑니다. 받아 둔 추천이 있으면 몇 곳인지 적습니다. 추천 장소 화면은 검색에서 지금 고른 숙소 기준이라, 예약한 뒤 다른 숙소로 바꿨거나 지금 숙소를 확인하지 못했으면 보내지 않고 그렇게 알립니다(`GET …/combination` 의 숙소 이름과 견줍니다).
- **결제 완료**: 주문이 `COMPLETED` 인지 먼저 확인하고 예약번호 · 항공 · 숙소 · 결제 요약을 여기서 읽습니다. 예약이 확정됐다는 말은 내 여행이 그렇게 답했을 때만 합니다. 내 여행만 실패하면 결제가 끝났다는 것은 그대로 알리고 예약 내역 칸에서 다시 시도하게 하며, 앞서 받은 내역이 있으면 옛 내역이라고 알리고 보여 줍니다.
- **다시 읽는 때**: 화면을 열 때마다, 그리고 주문이 끝난 것을 확인하면 내 여행과 결제 권한(이번 달에 쓴 금액)을 다시 읽습니다(`useCheckout`).
- **아직 없는 것**: 체크인 · 체크아웃 시각과 할부 정보, 메일이 받은편지함에 닿았는지(반송 · 스팸 처리)는 백엔드에 없어 적지 않습니다.
- **Mock**: 목 검색 결과의 날짜는 정해져 있어, 출발일이 지났으면 결제할 때 같은 일정을 4주 단위로 뒤로 옮깁니다(`src/mocks/fixtures/trips.ts`).

### 문서함과 예약 확정 메일

내 여행의 첫 여행과 `/trips/:tripId` 에는 문서함이, 결제 완료에는 메일 상태와 [모두 PDF로 받기]가 있습니다(`src/shared/api/tripDocuments.ts`). 백엔드에 이 API 가 아직 없으면(`COMMON404`) 그 칸에만 불러오지 못했다고 알리고, 일정 · 결제 요약 · 결제 완료는 그대로 보여 줍니다.

- **`GET /trips/{tripId}/documents`** — 문서 목록(`RECEIPT` · `FLIGHT` · `STAY`)과 마지막으로 요청한 메일. 모르는 문서는 빼고, 모르는 메일 상태는 "확인하지 못했다"고 적습니다. 어느 쪽도 문서함 전체를 실패로 만들지 않습니다.
- **`GET /trips/{tripId}/documents/pdf?type=`** — PDF 한 건. `type` 을 빼면 모든 문서가 한 파일입니다. 로그인 토큰이 필요해 링크로 열지 않고 받아서 저장합니다(`saveFile`). 파일 이름은 목록의 `fileName`, 모두 받기는 `trupass-{주문번호}.pdf` 입니다(`Content-Disposition` 은 CORS 로 열려 있지 않아 읽을 수 없습니다). 실패하면 본문이 JSON 이라 다른 API 처럼 `ApiError` 가 됩니다.
- **`POST /trips/{tripId}/documents/mail`** — 확정 메일을 가입 이메일로 다시 보냅니다. 여행마다 24시간에 5번까지이고(`DOCUMENT429_1`), 이미 보내는 중이면 그 메일의 상태가 옵니다.
- **개인 정보**: PDF 에는 여행자 이름이 있습니다. 받은 파일은 쿼리 캐시 · 저장소 · 로그에 남기지 않고, 파일 주소(object URL)는 저장을 시작한 뒤 해제합니다. PDF 와 다시 보내기는 누른 사람의 토큰으로만 보내고(`authFetchAs`), 받는 사이 계정이 바뀌었으면 저장하지 않습니다.
- **메일 상태**(`mailView.ts`): 메일은 세 문서를 붙인 한 통입니다. `SENT` 는 발송 서비스가 받았다는 뜻이라 "도착했다"고 쓰지 않고, `SIMULATED`(서버의 메일 연동이 mock. 로컬 · 개발 기본값)는 보냈다고 쓰지 않습니다. 보내는 중(`PENDING`)이면 5초마다 문서함을 다시 읽고, 1분이 지나면 멈춘 뒤 시간이 걸리고 있다고 알립니다(`useTripDocuments`).
- **확인 중인 예약**: 문서 목록이 비고 PDF · 다시 보내기는 `DOCUMENT409_1` 입니다. 버튼을 두지 않고, 누르는 사이 바뀌었으면 내 여행을 다시 읽어 확인 중 화면으로 바꿉니다.
- **Mock**: 예약이 끝난 뒤 7초 동안 보내는 중이다가 보낸 것이 됩니다. 내 여행 · 결제 완료 주소에 `?mockScenario=mailSimulated`(실제로 보내지 않음) 나 `mailFailed`(보내지 못함)를 붙이면 그 상태가 됩니다(`src/mocks/fixtures/documents.ts`).

## 검색 (API)

새 검색 → 검색 중 → 검색 결과를 백엔드 검색 API 에 연결했습니다. **화면은 배포본(trupass.online) · 피그마 디자인이 기준**이고,
API 는 그 화면을 그대로 채우도록 맞춥니다(FE 가 와이어프레임, 백엔드가 그에 맞춘 API). 시작 · 진행 상태 · 취소 · 요청 표 · 선택한 조합(B1 · B2)은
백엔드 develop 의 공개 API(`SearchController` · `SearchResDTO`)와 맞췄고, 결과 목록 · 조합 바꾸기 · 수정 요청 · 검색 기록은
FE 가 배포본 결과 화면에 맞춰 먼저 적은 계약입니다(아래 [백엔드에 요청할 것](#백엔드에-요청할-것-결과-화면-api)). 백엔드가 올리기 전까지는
**Mock API(MSW)로 동작**하고, 올라오면 Mock 을 끄고 확인합니다. FE 는 백엔드의 `/internal/*` 주소를 부르지 않습니다.

```
새 검색(/search) ── 마지막 칸에서 엔터 ── POST /searches {flightSentence, staySentence, experienceSentence}
   └▶ 검색 중(/search/progress?searchId=12&versionNo=1) ── 1.5초마다 GET …/progress
        COMPLETED → 결과(/results?searchId=12&versionNo=1)
        FAILED · CANCELED → 새 검색 (실패 이유 · 취소 안내, 적은 문장은 그대로)
   결과 ── GET /searches/{id}/versions/{n}   요청 표
        ── GET …/offers                      항공권 1~3순위, 항공권마다 숙소 1~3순위 · 추가 선택
        ── GET …/combination                 [선택한 조합] · 아래 합계 바 (처음 값 = 1순위 항공권 + 그 항공권의 1순위 숙소)
        ── PUT …/combination                 항공권 · 숙소 · 추가 선택을 고를 때마다 (서버가 다시 계산한 금액을 그대로 보인다)
        ── POST /searches/{id}/versions      수정 요청 독 → 새 버전(v2)의 검색 중 → 결과
        ── GET /searches/{id}/versions       다시 찾은 결과(v2~)의 [검색 기록]
```

- **입력**: 항공 문장만 꼭 적어야 하고 숙소 · 체험 문장은 비워도 됩니다(빈 문자열로 보냅니다). 셋 다 500자까지입니다. API 에 붙은 설정에서는 칸을 시안 문장으로 미리 채우지 않고, 앞서 적어 둔 문장만 다시 채웁니다(예시는 빈 칸에 연하게만 보입니다).
- **로그인 전에 시작하면** 적은 문장을 `sessionStorage` 에 둔 채 `/login?from=search` 로 보냅니다. 로그인(처음이면 회원 정보 입력)을 마치면 `/search?start=1` 로 와서 같은 문장으로 곧바로 검색합니다. 랜딩에서 로그인한 채 문장을 다 적어도 같습니다.
- **시작 실패**는 백엔드 문장을 그대로 보여 주고 적은 문장은 남겨 둡니다: 진행 중인 검색이 이미 있음(`SEARCH409_1`), 하루 검색 횟수 초과(`SEARCH429_1`), 입력값 오류(`COMMON400_1`).
- **단계**는 `progressStep` 으로 그립니다. 항공과 숙소를 동시에 찾아 폴링 사이에 단계를 건너뛸 수 있으므로, 지금 단계보다 앞선 단계는 모두 끝난 것으로 그립니다. 시간을 가정한 단계 움직임은 없습니다.
- **지구본**은 나라 코드(alpha-2)를 숫자 코드로 바꿔 칠합니다(`src/features/search/countries.ts`: KR · JP · TH · TW · HK · SG · VN). 표에 없는 나라는 칠하지 않고, 문장 해석 전(나라를 모름)에는 기본 상태입니다. 응답에 좌표가 없으므로 경로는 나라 도형의 중심(`geoCentroid`)을 잇고, 지도 데이터에 도형이 없는 홍콩 · 싱가포르는 고정 좌표를 씁니다. 이름표는 도시(`originCity` · `destinationCity`)를 씁니다. 국내 노선(서울 → 제주처럼 같은 나라)은 경로 대신 도착지 점만 보입니다.
- **실패 이유**: `FAILED` 면 백엔드의 `failureReason` 을 새 검색 화면에 보여 줍니다. 비어 있으면 "검색하지 못했습니다. 문장을 고쳐 다시 시도해 주세요." 입니다.
- **3분**이 넘도록 진행 중이면 "오래 걸리고 있습니다" 안내와 [검색 취소]를 보입니다(서버의 `startedAt` 부터 셉니다). 취소가 409(`SEARCH409_2`, 이미 끝남)면 진행 상태를 한 번 다시 읽고 그 상태대로 갑니다.
- **결과 화면은 예시 화면과 같은 컴포넌트**를 씁니다(`OptionTable` · `FlightRow` · `StayCard` · `AddOn` · `SummaryPanel` · `HistoryPanel` · `Dock`). 예시 데이터와 API 응답을 같은 화면 모양(`src/features/results/view.ts`)으로 옮겨 그리므로, 예시 화면은 배포본과 픽셀까지 같고 API 화면도 같은 모양입니다.
- **항공권 표**: 항공권은 요청에 가까운 순(rank 1, 2, 3)으로 한 줄씩, 줄을 펼치면 그 항공권 일정에 맞는 숙소 1~3순위와 추가 선택(위탁 수하물, 조식이 빠진 숙소의 조식)이 나옵니다. 처음에는 1순위 항공권과 그 항공권의 1순위 숙소가 골라져 있습니다. "추천 숙소 3곳, 254,800원부터"의 금액은 서버의 `stayFromAmount` 입니다. 항공사 로고와 한국어 이름은 `src/assets/brands/airlines.json` 에 IATA 코드로 적어 둔 항공사(한국 · 일본 · 중화권 · 동남아 위주 55곳, Duffel 테스트 모드에서 나온 항공사 포함)만 붙고, 그 밖의 항공사는 서버가 준 이름만 적습니다. 로고는 KE · 7C 는 Wikimedia Commons, 나머지는 Duffel 이 항공사별로 제공하는 로고 SVG 입니다. 항공사는 항공권을 파는 곳(Duffel 의 owner)이라, 한에어(HR)처럼 다른 항공사 편(7C · KE 편명)을 파는 곳이 나올 수 있습니다. 숙소 사진이 없으면(`imageUrl` null) 순위대로 디자인의 객실 사진을 씁니다. 요금 조회처(Duffel · LiteAPI)는 마크와 이름으로 적고, 마크가 없는 곳은 이름만 적습니다.
- **더 본 항공권 · 숙소**: 결과 목록의 `moreFlights`(4순위부터, 표식 없음)가 있으면 표 아래 [항공권 N건 더보기]로 같은 모양의 줄을 이어 붙이고 [접기]로 다시 접습니다. 항공권마다 `moreStays`(4순위부터, 표식 없음)가 있으면 펼친 자리의 숙소 카드 아래에 "4–6 / 7" 과 [이전 숙소 · 다음 숙소]를 두어 3곳씩 넘겨 봅니다(모바일은 옆으로 쓸어도 넘어갑니다). 고르는 방법 · 보내는 값(같은 id, 같은 `PUT …/combination`)은 추천한 것과 같습니다. 둘 다 비었거나 없으면(예전 응답) 버튼 · 넘기기 없이 예전 화면 그대로입니다. 찾은 건수 제목("항공권 3건을 찾았습니다")과 "추천 숙소 3곳, …부터"는 추천한 것만 셉니다.
- **고르기**: 항공권 · 숙소 · 추가 선택을 누르면 화면의 라디오 · 체크는 바로 바뀌고 `PUT …/combination` 을 보냅니다. [선택한 조합] · 아래 합계 바는 서버가 돌려준 금액으로만 바뀝니다. 다른 항공권을 고르면 같은 숙소가 그 일정에 있으면 그대로, 없으면 1순위 숙소를 고르고, 고른 수하물은 이어서 고릅니다(조식은 풀립니다 — 예시 화면과 같은 규칙). 빠르게 여러 번 고르면 마지막에 고른 것만 이어서 보내고, 서버가 거절하면 마지막으로 저장된 조합으로 되돌리고 이유를 보여 줍니다.
- **금액**: 서버의 `priceAmount` · `stayFromAmount` · `flightAmount` · `stayAmount` · `addonAmount` · `totalAmount` · `budgetGap` 을 그대로 보여 줍니다(FE 는 더하거나 빼지 않습니다. Mock 도 미리 적어 둔 표에서 찾기만 합니다). 오는 편이 없으면 편도로 보입니다. 요금은 테스트 데이터라 [선택한 조합] 아래에 백엔드의 `dataNotice`(없으면 같은 고정 문구)를 둡니다.
- **목적지 여행 정보(외교부 여행경보·무비자) 표식**: 검색 조건의 `destinationInfo` 로 결과 제목 아래에 둡니다(`src/features/results/TravelBadges.tsx`). 값이 없으면 숨김. 출처 줄("출처: 외교부 해외안전여행 · 조회 시각 기준") 필수.
- **수정 요청 독**: 적은 문장으로 `POST /searches/{id}/versions` 를 보내 새 버전의 검색 중 화면으로 갑니다. 다시 찾은 결과(v2~)는 배포본의 수정 결과 화면처럼 맨 위에 바뀐 점(`changeSummary`), 요청 표에 [변경] 표식(`changed`), 새로 들어온 숙소에 [새로 찾음](`isNew`), 오른쪽에 [검색 기록]을 둡니다.
- 조합이 아직 없으면(`COMBINATION404_1`) 진행 상태를 보고 검색 중 · 새 검색으로 보냅니다. 끝났는데 항공권이 없으면 새 검색으로 이끄는 안내를 둡니다.
- **요청 표**는 배포본처럼 머리글 줄("적은 문장 / 이렇게 찾았습니다")과 알약 표식을 둡니다. 백엔드가 조건을 채운 이유(`note`)가 문장이면 알약 대신 값 아래 작은 글로 둡니다. 조건 이름 칸은 가장 긴 이름에 맞춰 넓어집니다(최소 36px, "출발 시간대"처럼 다섯 글자 라벨이 있습니다).
- 주소에 `searchId` · `versionNo` 가 없거나 `?rev=2` 면 예시 화면을 그대로 보여 줍니다. 로그인 없이 화면만 보는 설정(off)도 늘 예시 화면입니다.

코드: 쿼리 훅 `src/shared/api/queries/searches.ts`, 화면 `src/features/search/SearchProgressScreen.tsx` · `src/features/results/SearchResultScreen.tsx`, 고르기 `src/features/results/offerChoice.ts`, 화면 모양 `src/features/results/view.ts`, 시작 `src/features/search/useStartSearch.ts`.

### Mock 시나리오

`VITE_USE_MOCK=true` 로 띄우고 새 검색 주소에 `?mockScenario=` 를 붙여 검색을 시작합니다(예: `/search?mockScenario=searchSlow`). 진행 상태는 시작한 뒤 흐른 시간으로 바뀝니다: 0–2초 문장 해석, 2–5초 항공, 5–7초 숙소, 7–9초 결과 정리, 그 뒤 완료. Mock 은 문장과 상관없이 늘 같은 여행(서울(인천) → 도쿄, 성인 2명 3박)을 돌려줍니다. 결과 목록은 디자인의 예시 검색과 같은 항공권 3건 × 항공권마다 숙소 3곳이고(기본 조합 909,000원), 조합마다의 금액은 `src/mocks/fixtures/offers.ts` 에 미리 적어 둔 표에서 찾습니다. 수정 요청을 보내면 v2(숙소를 "우에노역 도보 5분 이내"로 다시 찾은 결과)를 돌려줍니다. 요청 표의 조건 이름 · 값 모양과 오류 코드 · 문장은 백엔드와 같습니다. 백엔드처럼 진행 중인 검색이 있으면 새 검색은 `SEARCH409_1` 입니다(탭을 새로 열면 Mock 검색 기록이 비워집니다).

| 시나리오       | 동작                                                                         |
| -------------- | ---------------------------------------------------------------------------- |
| (없음)         | 네 단계를 거쳐 완료 → 결과                                                   |
| `searchFailed` | 문장 해석 중 3초 뒤 `FAILED` → 새 검색에 `failureReason`(지원하지 않는 도시) |
| `searchSlow`   | 숙소 단계에서 멈춤 → 시작 3분 뒤 "오래 걸리고 있습니다"와 취소 버튼          |
| `skipStay`     | `FLIGHT` 에서 바로 `SUMMARY` (숙소 단계를 건너뜀)                            |
| `noBudget`     | `budgetAmount` · `budgetGap` 이 null → 예산 "정하지 않음"                    |
| `overBudget`   | `budgetGap` 이 음수 → "109,000원 초과"                                       |
| `rateLimited`  | 검색 시작이 429(`SEARCH429_1`) → 백엔드 문장을 새 검색에 보임                |
| `moreOffers`   | `moreFlights` · `moreStays` 가 있음 → [항공권 3건 더보기] · 숙소 넘기기      |

내 여행 · 결제 완료 주소에 붙이는 시나리오입니다(예: `/trips?mockScenario=mailFailed`). 주소에 붙어 있는 동안만 적용됩니다.

| 시나리오        | 동작                                                                         |
| --------------- | ---------------------------------------------------------------------------- |
| (없음)          | 확정 메일이 보내는 중(7초) → 보냄(`SENT`)                                    |
| `mailSimulated` | 보내는 중 → 실제로 보내지 않음(`SIMULATED`). 다시 보내기 없이 PDF 로 받게 함 |
| `mailFailed`    | 보내는 중 → 보내지 못함(`FAILED`) → [메일 다시 보내기]                       |

### 실제 백엔드로 확인하기

검색 공개 API(시작 · 진행 상태 · 취소 · 요청 표 · 선택한 조합)는 백엔드 develop 에 들어와 있습니다(TRUPASS-BE PR #22). `openapi/trupass.yaml` 의 그 정의는 백엔드 코드(`SearchResDTO`)와 맞췄습니다. 결과 목록 · 조합 바꾸기 · 수정 요청 · 검색 기록은 백엔드가 아래 계약대로 올린 뒤에 실제로 붙습니다(그 전에는 결과 화면이 항공권 목록을 불러오지 못했다고 안내합니다).

1. 백엔드를 로컬(`http://localhost:8080`)에서 띄우고 `pnpm gen:api --remote` 로 `/v3/api-docs` 의 스키마를 뽑아 손으로 쓴 정의와 한 번 더 비교합니다. 다르면 백엔드에 알립니다(Swagger: `http://localhost:8080/swagger-ui`).
2. `.env.local` 을 `VITE_USE_MOCK=false` · `VITE_API_BASE_URL=http://localhost:8080` · `VITE_GOOGLE_CLIENT_ID=<클라이언트 ID>` 로 두고 검색 한 번이 끝까지(결과의 요청 표 · 선택한 조합) 되는지 봅니다.
3. 운영 확인은 백엔드가 검색 API 를 배포한 뒤에 합니다. **그 전에 이 화면이 운영에 나가면 Google 로그인을 켠 배포에서는 검색 시작이 실패합니다**(운영 백엔드에 `POST /searches` 가 없음).

### 백엔드와 정리한 것

- **오류 코드**: 없는 검색 · 버전(또는 남의 검색)은 `SEARCH404_1` · `SEARCH404_2`, 조건에 맞는 항공편 · 숙소 없음은 `SEARCH404_3` · `SEARCH404_4` 입니다. 진행 중인 검색이 있으면 `SEARCH409_1`, 이미 끝난 검색을 취소하면 `SEARCH409_2`, 하루 검색 횟수를 넘으면 `SEARCH429_1` 입니다. FE 는 코드가 아니라 상태와 백엔드 문장으로 처리하고, 코드로 가르는 곳은 `COMBINATION404_1` 하나입니다.
- **실패 이유**: `FAILED` 일 때 `failureReason` 에 한국어 문장이 들어옵니다(`failureCode` 도 함께 옵니다). FE 는 그 문장을 보여 줍니다.
- **요금 안내(`dataNotice`)**: 결과 목록(`/offers`)의 `dataNotice` 를 [선택한 조합] 아래에 그대로 보여 줍니다(없으면 같은 고정 문구). 요금 조회처 문장과 외화 환산 문장("외화 요금은 환율을 적용해 원화로 바꾼 참고 금액입니다.")은 백엔드가 붙이므로, FE 는 문장을 만들거나 잇지 않습니다. 환율 출처(ExchangeRate-API)는 푸터의 "Rates By Exchange Rate API" 링크로 적습니다.
- **좌표 · 출발 도시**: 좌표는 주지 않습니다. 출발 도시는 `originCity` 로 옵니다.
- **시각 형식**: TRUPASS-BE PR #24 가 머지되면 `departTimeFrom` · `departTimeTo` 가 `"06:00"` 으로 옵니다. FE 는 앞 다섯 글자만 쓰므로 `"06:00:00"` 이어도 괜찮습니다.
- **입력 규칙**: 항공 문장은 비울 수 없고 숙소 · 체험 문장은 빈 문자열이 됩니다(`SearchReqDTO.Start`). 새 검색 화면도 같은 규칙이고, 칸은 배포본처럼 엔터로 다음 칸에 가며 항공 문장이 비었는지는 검색을 시작할 때 확인합니다.

### 백엔드에 요청할 것 (결과 화면 API)

배포본 결과 화면(항공권 1~3순위 → 줄을 펼치면 그 항공권의 숙소 1~3순위 → 골라서 조합, (1,1)이 기본)을 그대로 채우려면 아래 모양이 필요합니다. 자세한 필드는 `openapi/trupass.yaml` 의 `SearchOffers` · `OfferFlight` · `OfferStay` · `OfferAddon` · `ChangeCombinationBody` · `ReviseSearchBody` · `SearchVersionSummary` 에 적었습니다. 금액은 모두 서버가 계산한 원 단위 정수입니다.

- **`GET /searches/{id}/versions/{n}/offers`** — `flights[]` 는 요청에 가까운 순(`rank` 1, 2, 3). 항공권마다 그 일정(가는 편 도착일 ~ 오는 편 출발일)에 예약할 수 있는 숙소를 `stays[]` 에 순위 순(`rank` 1, 2, 3)으로 담습니다. 지금의 `options` · 평평한 `flights` · `stays` 대신 이 중첩 모양입니다.
  - 항공권: `rank` · `flightOfferId` · `source` · `airlineCode` · `airlineName` · `cabinClass` · `passengerCount` · `priceAmount`(전체 인원 왕복) · `baggage`("위탁 23kg 포함") · `fit`(요청과 맞는 점 한 문장) · `tags`(["추천"], ["최저가"]) · `outbound` · `inbound`(편도면 null) · `stayFromAmount`(그 항공권 숙소의 최저 요금) · `stays` · `addons`(위탁 수하물)
  - 숙소: `rank` · `stayOfferId` · `source` · `hotelName` · `stars` · `area`("우에노역 도보 3분", 없으면 `address`) · `roomType` · `breakfastIncluded` · `refundable` · `cancelPolicy`("체크인 2일 전까지 무료 취소") · `checkIn` · `checkOut` · `nights` · `priceAmount`(숙박 기간 전체) · `imageUrl`(LiteAPI 의 대표 사진) · `tags`(["추천"]) · `isNew`(수정 요청 뒤 새로 들어온 숙소) · `addons`(조식이 빠진 숙소의 조식)
  - 추가 선택: `addonId` · `kind`(`BAGGAGE` · `BREAKFAST` · `OTHER`) · `label`("위탁 수하물 한 개 추가") · `detail`("성인 2명 왕복") · `amount`
  - 위쪽: `adultCount` · `nights` · `budgetAmount` · `priceCheckedAt` · `dataNotice` · `notices`
- **`GET …/combination`** — 검색이 끝나면 1순위 항공권 + 그 항공권의 1순위 숙소를 기본 조합으로 저장해 둡니다(지금과 같음). `addons[]` 에 `kind` 를 더해 주세요.
- **`PUT …/combination`** `{flightOfferId, stayOfferId, addonIds}` — 항공권은 `flights` 나 `moreFlights` 에 있어야 하고(아니면 `COMBINATION400_1`), 숙소는 그 항공권의 `stays` 나 `moreStays` 에 있어야 하고(아니면 `COMBINATION400_2`), 추가 선택은 그 항공권 · 숙소의 `addons` 에 있어야 합니다(아니면 `COMBINATION400_3`). 응답은 다시 계산한 조합입니다.
- **`POST /searches/{id}/versions`** `{revisionRequest}` — 수정 요청 독. 끝난 최신 버전에 다음 버전을 만들고 검색 시작과 같은 응답을 줍니다. 새 버전의 요청 표는 바뀐 조건에 `changed: true`, `changeSummary` 에 바뀐 점 한두 문장을 줍니다.
- **`GET /searches/{id}/versions`** — 검색 기록: 버전마다 `versionNo` · `status` · `revisionRequest`(v1 은 null) · `startedAt` · `completedAt`, 최신이 맨 앞.
- 결제(사전 설정한 mandate 로 1순위 조합을 유예 시간 뒤 자동 결제 · 조합을 보고 토스로 직접 결제)와 그 화면(마이페이지 · 설정의 사전 권한, 회원 정보 입력 보완)은 이번 범위가 아니고 다음 작업에서 붙입니다.

## 테스트

- `pnpm test` — Vitest 로 단위 · 컴포넌트 테스트를 돌립니다. CI 에서도 돕니다.
- `pnpm test:flow` — 앱을 Google 로그인을 켠 설정으로 빌드(`dist-flow`)해 미리보기 서버로 띄우고, Playwright 로 랜딩부터 Google 로그인 · 회원 정보 입력 · 결제 완료 · 내 여행까지 실제 브라우저에서 눌러 봅니다.
  Google 과 백엔드는 검사 스크립트가 브라우저 안에서 대신 응답합니다(`scripts/flow/`: 백엔드 코드와 같은 규칙. 처음 가입, 이미 가입한 계정, 거절, 토큰 재발급, 로그아웃, 검색 시작 · 진행 상태 · 결과 목록 · 조합 바꾸기 · 수정 요청 · 취소, 결제 권한, 패스키 재확인, 주문 초안 · 승인 · 진행 상태, 내 여행, 문서함 PDF 저장과 메일 다시 보내기)
  (마우스 · 키보드 · 터치 · 움직임 줄이기). 1분 반쯤 걸리고 CI 에는 넣지 않았습니다. 화면의 동작을 고쳤다면 올리기 전에 돌려 주세요.
  처음 한 번은 브라우저를 받아야 합니다: `pnpm exec playwright install chromium`
  이미 떠 있는 서버를 검사하려면 `node scripts/flow-test.mjs --base=http://localhost:5173` 처럼 주소를 줍니다. 그 서버도 `scripts/flow-test.mjs` 의 `FLOW_ENV` 와 같은 환경 변수로 띄운 것이어야 합니다.

## API 타입

API 타입은 손으로 쓰지 않고 OpenAPI 스펙에서 **생성**합니다.

- 지금은 `openapi/trupass.yaml` 에 스펙을 둡니다. 로그인 · 사용자(`/auth/*`, `/users/me`)는 백엔드 코드에 맞춰 적었고, 검색(`/searches/...`)의 시작 · 진행 상태 · 취소 · 요청 표 · 선택한 조합은 팀 Notion "엔드포인트" DB 의 계약(B1 · B2)과 백엔드 코드에, 결과 목록 · 조합 바꾸기 · 수정 요청 · 검색 기록은 배포본 결과 화면에 맞춰 FE 가 먼저 적었습니다. 회원 정보 · 약관 판 · 여행자 · 회원 탈퇴(`/users/me/profile` · `DELETE /users/me` · `/terms` · `/travelers`)는 백엔드 `/v3/api-docs` 를, 주문(`/checkouts`)과 내 여행 · 문서함(`/trips`)은 백엔드 코드(`checkout` · `trip` · `document` 의 `controller` · `dto` · `exception`)를 옮겨 적었습니다(스키마 이름도 백엔드와 같습니다). 예전 초안의 `/api/...` 경로는 백엔드에 없어 지웠습니다.
- `pnpm gen:api --remote` 는 `schema.d.ts` 를 백엔드 스펙으로 바로 덮습니다. 지금은 검색 · 결제 권한 스키마 이름이 FE 초안과 달라(예: `SearchOffers` ↔ `Offers`) 덮으면 타입 오류가 수백 개 납니다.
  그래서 새 API 는 백엔드 `/v3/api-docs` 의 정의를 `openapi/trupass.yaml` 에 옮겨 적고 `pnpm gen:api` 로 만든 뒤, `--remote` 로 만든 결과(다른 파일로 뽑아)와 칸을 대조합니다. 스키마 이름을 백엔드와 맞추면 그때 `openapi/trupass.yaml` 을 백엔드 스펙으로 교체합니다.
- 호출은 `src/shared/api/client.ts` 의 `apiClient`(openapi-fetch)로 하고, 쿼리 훅은 `src/shared/api/queries/` 에 둡니다.
- 스펙을 바꾸면 `src/mocks/handlers.ts` 의 Mock 도 함께 맞춰주세요.

## 원칙

- 금액은 FE 가 계산하지 않습니다. 백엔드 값을 그대로 보여주고 표시용 포맷(`formatKrw`)만 합니다.
- FE 는 백엔드 core API 만 호출합니다 (AI 에이전트는 백엔드 뒤에 있음).

## 디렉터리

```
src/
├── app/        # App, router, routes, providers(QueryClient), SessionSync(앱을 열 때 로그인 확인)
│   └── layout/ # DesignLayout(디자인된 화면의 틀), AppHeader, AppFooter, 화면 전환
├── pages/      # 라우트 단위 페이지 (조립만 합니다)
├── features/   # 기능별 컴포넌트·훅
│               #   화면: landing, auth(Google 로그인 · 계정 메뉴), signup · profile(회원 정보 · 재동의), search, results, places,
│               #         pay, travelers(탑승객 · 투숙객), account(설정 · 탈퇴), mandate · passkey · paymentMethod, trips, styleguide
├── shared/
│   ├── api/    # client.ts, auth.ts(로그인 · 로그아웃), profile.ts(내 정보 · 회원 정보 · 약관 · 탈퇴), travelers.ts, schema.d.ts(생성물), queries/
│   ├── auth/   # 로그인 상태(session), 토큰을 붙이고 바꾸는 fetch(authFetch), 로그인 방식(mode)
│   ├── lib/    # env, format, cx, prompts(적어 둔 검색 문장), passkey, toss(카드 등록창, 결제 요청은 스텁)
│   ├── sample/ # 화면을 채우는 예시 데이터
│   └── ui/     # 공용 컴포넌트
├── styles/     # 디자인 시스템 CSS (tokens, components, screens)
├── assets/     # 사진, 지도, 로고, 지구본 경계 자료
├── mocks/      # MSW handlers, browser worker, fixtures, in-memory db
└── test/       # Vitest setup, MSW node server
scripts/
├── flow-test.mjs  # 흐름 검사 (pnpm test:flow)
├── flow/          # 흐름 검사가 쓰는 가짜 Google 로그인 스크립트와 가짜 백엔드
├── gen-api.mjs    # API 타입 생성 (pnpm gen:api)
└── logo/          # 로고 원본과 로고 · 파비콘 생성 스크립트
```

## 배포 (Vercel)

Vercel GitHub 연동으로 배포합니다 (CI 워크플로에는 포함하지 않음).

1. Vercel 대시보드 → **Add New → Project** → `TRUPASS/TRUPASS-FE` 저장소 Import
2. Framework Preset: **Vite** (Install `pnpm install`, Build `pnpm build`, Output `dist`).
   프리셋은 `vercel.json` 의 `framework` 로도 고정해 두어, 대시보드 설정이 비어 있어도 `dist` 를 찾습니다.
3. **Settings → Environment Variables** 에 환경별로 등록합니다. 값을 바꾼 뒤에는 **다시 배포(Redeploy)** 해야 반영됩니다(빌드할 때 들어가는 값).

   | 키                      | Production                                  | Preview                   |
   | ----------------------- | ------------------------------------------- | ------------------------- |
   | `VITE_GOOGLE_CLIENT_ID` | 클라이언트 ID — **운영 백엔드가 생긴 뒤에** | 넣지 않음                 |
   | `VITE_API_BASE_URL`     | 운영 백엔드 주소 (`https://…`)              | 넣지 않음                 |
   | `VITE_USE_MOCK`         | `false`                                     | `true`                    |
   | `VITE_TOSS_CLIENT_KEY`  | 토스 클라이언트 키                          | 토스 테스트 클라이언트 키 |
   - Preview 는 Mock 로그인으로 백엔드 없이 확인합니다 (미리보기 주소에서는 Google 버튼이 동작하지 않음).
   - Production 에 `VITE_GOOGLE_CLIENT_ID` 만 넣고 `VITE_API_BASE_URL` 이 없거나 localhost · http 이면 **빌드가 실패**합니다.
     실패한 빌드는 배포되지 않으니 이전 배포가 그대로 남습니다. 운영 백엔드가 아직 없으면 Production 은 비워 두세요(로그인 없이 화면만 이어 봄).

4. **Settings → General → Node.js Version** 을 26.x 로 설정
5. 이후 PR 마다 프리뷰 URL 이 생성되고 `main` 머지 시 프로덕션에 배포됩니다.

SPA 라우팅은 `vercel.json` 의 rewrite 로 처리합니다.

화면이 아직 예시 데이터라서 `index.html` 에 검색 엔진 수집을 막는 `robots` 메타(`noindex`)를 넣어 두었습니다. 실제 서비스를 열 때 뺍니다.
