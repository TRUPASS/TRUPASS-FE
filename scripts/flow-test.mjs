// 앱을 빌드해 실제 브라우저로 열고 랜딩부터 Google 로그인 · 회원 정보 입력 · 결제 완료 · 내 여행까지 눌러 본다 (움직임을 켠 채로).
// 마우스 · 키보드 · 터치 · 움직임 줄이기 네 가지 환경을 본다. 실패가 하나라도 있으면 종료 코드 1.
//
//   pnpm test:flow                              # 흐름 검사용으로 빌드(dist-flow)한 뒤 미리보기 서버를 띄워 검사한다
//   pnpm test:flow --only=auto                  # 자동 결제(7)만 검사한다. 나머지(1~6)만은 --only=main. 둘을 함께 돌려도 된다
//   node scripts/flow-test.mjs --base=<주소>     # 이미 떠 있는 서버를 검사한다 (아래 FLOW_ENV 와 같은 설정으로 띄운 것)
//
// Google 로그인과 백엔드(로그인 · 검색 API)는 진짜 대신 이 스크립트가 브라우저 안에서 응답한다 (scripts/flow/).
// 브라우저가 없으면 먼저 `pnpm exec playwright install chromium` 을 한 번 실행한다.
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import * as vite from 'vite';
import { createFakeBackend, mandateTerm } from './flow/fake-backend.mjs';
import { FAKE_GSI } from './flow/fake-google.mjs';
import { autoPaymentFlow } from './flow/auto-payment.mjs';

const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3);

// 흐름 검사용 빌드 설정: Google 로그인을 켜고, 백엔드 주소는 가짜 백엔드가 가로챌 곳으로 둔다.
// 이미 있는 환경 변수가 .env 파일보다 먼저이므로, 개발자의 .env.local 과 상관없이 같은 빌드가 나온다.
const FLOW_ENV = {
  VITE_USE_MOCK: 'false',
  VITE_API_BASE_URL: 'http://localhost:8080',
  VITE_GOOGLE_CLIENT_ID: '000000000000-flowtest.apps.googleusercontent.com',
  // Google 지도 스크립트는 받지 않는다(아래 open). 지도 자리에는 숙소 이름과 링크가 남고, 키가 있어야 부르는 것들은 부른다
  VITE_GOOGLE_MAPS_API_KEY: 'flow-test',
};
// 1)~6) 은 앞에서 만든 회원 · 검색 · 여행을 뒤에서 이어 써서 함께 돌리고, 7) 은 가짜 백엔드가 따로라 혼자 돌릴 수 있다
const only = arg('only');
const OUT_DIR = `dist-flow/${only || 'all'}`;

// 배포(vercel.json)가 경로마다 붙이는 응답 헤더. 미리보기 서버에도 똑같이 붙여 CSP 를 켠 채로 검사한다
const DEPLOY_HEADERS = JSON.parse(
  readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'),
).headers.map((rule) => ({ ...rule, path: new RegExp(`^${rule.source}$`) }));
const deployHeaders = {
  name: 'deploy-headers',
  configurePreviewServer: ({ middlewares }) =>
    void middlewares.use((req, res, next) => {
      const { pathname } = new URL(req.url, 'http://localhost');
      for (const { path, headers } of DEPLOY_HEADERS)
        if (path.test(pathname)) for (const h of headers) res.setHeader(h.key, h.value);
      next();
    }),
};

// 빌드하고 미리보기 서버로 띄워 주소를 돌려준다
async function startPreview(port = only === 'auto' ? 4320 : 4319) {
  Object.assign(process.env, FLOW_ENV);
  await vite.build({ logLevel: 'error', build: { outDir: OUT_DIR, emptyOutDir: true } });
  try {
    const preview = await vite.preview({
      logLevel: 'error',
      build: { outDir: OUT_DIR },
      preview: { port, strictPort: true, host: '127.0.0.1' },
      plugins: [deployHeaders],
    });
    return { base: `http://127.0.0.1:${port}`, stop: () => preview.close() };
  } catch (error) {
    throw new Error(`미리보기 서버가 ${port} 포트에 뜨지 않았다.`, { cause: error });
  }
}

const server = arg('base') ? { base: arg('base'), stop() {} } : await startPreview();
const backend = createFakeBackend();
const url = (path) => server.base + path;
const browser = await chromium.launch();
const errs = [];
let failed = 0;
const ok = (name, cond, extra = '') => {
  if (!cond) failed++;
  console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : ''));
};
const open = async (opts, api = backend) => {
  const ctx = await browser.newContext(opts);
  // Google 로그인 스크립트와 백엔드 대신 응답한다 (컨텍스트마다 저장소는 따로, 가짜 백엔드의 가입 기록은 함께 쓴다)
  await ctx.route('https://accounts.google.com/gsi/client', (route) =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: FAKE_GSI }),
  );
  await ctx.route(`${FLOW_ENV.VITE_API_BASE_URL}/**`, (route) => api.handle(route));
  await ctx.route('https://maps.googleapis.com/**', (route) => route.abort());
  // Vercel 분석 스크립트(/_vercel/…)는 Vercel 에서만 있다. 미리보기 서버는 그 주소에 index.html 을 돌려주므로 빈 스크립트로 대신한다
  await ctx.route('**/_vercel/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }),
  );
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('PAGEERR ' + e.message));
  // CSP 가 막은 것은 브라우저가 콘솔 에러로만 알린다. 하나라도 있으면 실패로 센다
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('Content Security Policy'))
      errs.push('CSP ' + m.text());
  });
  return { ctx, page };
};
const D = { viewport: { width: 1440, height: 900 } };
const at = (page, path) => new URL(page.url()).pathname + new URL(page.url()).search === path;
// 오른쪽이 잘려 보이지 않는 글자 · 버튼 · 입력칸. 바탕이 overflow-x: clip 이라 문서의 너비로는 넘침을 알 수 없어 요소마다 잰다.
// 화면 너비와, 넘친 것을 자르는 상위 칸의 오른쪽 끝까지 본다. 옆으로 밀어 볼 수 있는 칸 안은 뺀다
const spills = (page) =>
  page.evaluate(() => {
    const hasText = (el) =>
      el.matches('button, a, input, select, textarea') ||
      [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    const edgeOf = (el) => {
      let right = window.innerWidth;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const { overflowX } = getComputedStyle(p);
        if (overflowX === 'auto' || overflowX === 'scroll') return Infinity;
        if (overflowX !== 'visible') right = Math.min(right, p.getBoundingClientRect().right);
      }
      return right;
    };
    return [...document.querySelectorAll('body *')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0 || !hasText(el)) return false;
        if (el.closest('[aria-hidden="true"], .vh')) return false;
        return getComputedStyle(el).visibility !== 'hidden' && r.right > edgeOf(el) + 1;
      })
      .map((el) => `${el.tagName}.${el.className} ${el.textContent.trim().slice(0, 20)}`)
      .slice(0, 5);
  });
// 항공권 시간표에서 소요 시간과 출발 · 도착 시각 사이의 가장 좁은 틈(px). 겹치면 0 이하이고, 잴 시간표가 없으면 null
const legGap = (page) =>
  page.evaluate(() => {
    const gaps = [...document.querySelectorAll('.lg2-t')].flatMap((row) => {
      const [dep, dur, arr] = ['.e:first-child', '.m span', '.e:last-child'].map((s) =>
        row.querySelector(s).getBoundingClientRect(),
      );
      return [dur.left - dep.right, arr.left - dur.right];
    });
    return gaps.length ? +Math.min(...gaps).toFixed(1) : null;
  });
// 화면을 넘긴다. 주소가 바뀐 뒤 새 화면이 그려지기까지 한 박자가 있으므로, 도착한 화면의 요소(ready)를 주면 그것까지 기다린다
const go = async (page, pattern, action, ready) => {
  await Promise.all([page.waitForURL(pattern, { timeout: 8000 }), action()]).catch(() => {});
  if (ready) await page.waitForSelector(ready, { timeout: 4000 }).catch(() => {});
};

// 패스키 창을 대신한다 (page.evaluate 로 단다. 새로고침하면 사라지므로 다시 단다).
// 주소가 IP(127.0.0.1)라 진짜 패스키 창은 뜨지 않는다. 처음 closes 번은 취소하고, 그 뒤로는 서명하거나 새로 만든 것처럼 답한다
const fakePasskey = (closes) => {
  let opened = 0;
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  const answer = (response) => () => {
    opened += 1;
    if (opened <= closes) return Promise.reject(new DOMException('취소', 'NotAllowedError'));
    return Promise.resolve({
      id: 'flow',
      rawId: bytes,
      type: 'public-key',
      response: { clientDataJSON: bytes, ...response },
      getClientExtensionResults: () => ({}),
    });
  };
  navigator.credentials.get = answer({ authenticatorData: bytes, signature: bytes });
  navigator.credentials.create = answer({
    attestationObject: bytes,
    getTransports: () => ['internal'],
  });
};

// 랜딩의 스크롤 구간([data-sec]) 안의 한 자리(0–1)로 간다
const toStop = (page, k, f) =>
  page.evaluate(
    ([k, f]) => {
      const el = document.querySelector(`[data-sec="${k}"]`);
      const r = el.getBoundingClientRect();
      window.scrollTo(0, r.top + window.scrollY + f * Math.max(0, r.height - window.innerHeight));
    },
    [k, f],
  );
const svc = (page) =>
  page.evaluate(() => ({
    on: document.querySelector('.lp-svc').dataset.on,
    focus: document.activeElement && document.activeElement.name,
  }));
// 결과 화면: 항공권 한 줄, 그 줄의 숙소 · 추가 선택
const ROW = (id) => `.fo:has(input[name="flight"][value="${id}"])`;
const STAY = (fid, hid) => `${ROW(fid)} label.sc:has(input[value="${hid}"])`;
const total = (page) => page.evaluate(() => document.querySelector('.sum .t-h1.num').textContent);

/* 1) 랜딩 → 로그인 → 회원 정보 입력 → 검색 중 → 결과 → 수정 요청 */
if (only !== 'auto') {
  const { ctx, page } = await open(D);
  await page.goto(url('/'));
  await page.waitForTimeout(600);
  ok(
    '랜딩: 오른쪽 위 [검색 시작] 끝에 동그란 화살표가 있다',
    await page.evaluate(() => {
      const a = document.querySelector('.lp-top a.cta .arr');
      return (
        !!a && a.getBoundingClientRect().width >= 24 && a.getAttribute('aria-hidden') === 'true'
      );
    }),
  );
  await toStop(page, 'hero', 0.5);
  await page.waitForTimeout(900);
  const p = await page.evaluate(
    () => +document.querySelector('.lp-hero').style.getPropertyValue('--p'),
  );
  ok('하늘: 스크롤 진행도를 따라간다', Math.abs(p - 0.5) < 0.02, 'p=' + p);
  ok(
    '하늘: 진행 50%에서 소개 문장이 보인다',
    +(await page.evaluate(() => getComputedStyle(document.querySelector('.hero-t')).opacity)) >
      0.95,
  );
  const counts = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.lp-stats [data-count]')].map((e) => e.textContent).join(','),
    );
  await toStop(page, 'stats', 0.3);
  await page.waitForTimeout(700);
  const mid = await counts();
  await toStop(page, 'stats', 1);
  await page.waitForTimeout(900);
  const end = await counts();
  ok('숫자: 스크롤에 맞춰 센다', end === '6,23,9,30' && mid !== end, mid + ' → ' + end);
  await page.evaluate(() => document.querySelector('#how').scrollIntoView());
  await page.waitForTimeout(500);
  const PREV = '.how-car .btn[aria-label="이전 걸음"]';
  const NEXT = '.how-car .btn[aria-label="다음 걸음"]';
  ok(
    '이용 방법: 첫 장에서는 이전 버튼이 꺼져 있다',
    (await page.getAttribute(PREV, 'aria-disabled')) === 'true',
  );
  for (let i = 0; i < 4; i++) {
    await page.click(NEXT);
    await page.waitForTimeout(250);
  }
  const car = await page.evaluate(() => ({
    done: document.querySelector('.lp-how').classList.contains('done'),
    on: [...document.querySelectorAll('.how-sl')].findIndex((s) => s.classList.contains('on')),
    next: document
      .querySelector('.how-car .btn[aria-label="다음 걸음"]')
      .getAttribute('aria-disabled'),
    dot: [...document.querySelectorAll('.how-dots button')].findIndex((d) =>
      d.getAttribute('aria-current'),
    ),
  }));
  ok(
    '이용 방법: 마지막 장에서 스크롤 권유가 나타난다',
    car.done && car.on === 4 && car.next === 'true' && car.dot === 4,
    JSON.stringify(car),
  );
  await page.waitForTimeout(600);
  await page.click('.how-go');
  await page.waitForTimeout(1900);
  let st = await svc(page);
  ok(
    '스크롤 권유를 누르면 항공 문장 칸으로 가서 커서를 둔다',
    st.on === '0' && st.focus === 'flight',
    JSON.stringify(st),
  );
  await page.keyboard.type('크리스마스 전에 부산에서 오사카, 저녁 출발');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2100);
  st = await svc(page);
  ok('엔터: 숙소 문장 칸으로 넘어간다', st.on === '1' && st.focus === 'stay', JSON.stringify(st));
  await page.keyboard.type('난바역 근처 깔끔한 호텔 2박');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2100);
  st = await svc(page);
  ok('엔터: 체험 문장 칸으로 넘어간다', st.on === '2' && st.focus === 'exp', JSON.stringify(st));
  await page.keyboard.type('먹거리 위주, 유니버설 하루');
  const veil = page
    .waitForFunction(() => document.documentElement.classList.contains('leaving'), null, {
      timeout: 2000,
    })
    .then(
      () => true,
      () => false,
    );
  await go(page, '**/login?from=search', () => page.keyboard.press('Enter'), '.rc');
  ok(
    '세 번째 엔터: 구름 장막이 덮인 뒤 로그인(검색 경로)으로 넘어간다',
    at(page, '/login?from=search') && (await veil),
  );
  await page.waitForTimeout(300);
  ok(
    '로그인: 장막이 걷힌다',
    await page.evaluate(
      () =>
        !document.documentElement.classList.contains('leaving') &&
        document.body.classList.contains('veil-in'),
    ),
  );
  const said = await page.evaluate(() => ({
    title: document.title,
    status: document.querySelector('#root > p[role="status"]').textContent,
  }));
  ok(
    '화면이 바뀌면 새 화면의 이름을 스크린리더에 알린다',
    said.title === '로그인 | Trupass' && said.status === said.title,
    JSON.stringify(said),
  );
  const rc = await page.evaluate(() =>
    [...document.querySelectorAll('.rc .v')].map((e) => e.textContent),
  );
  ok(
    '로그인: 적은 문장 세 개가 그대로 보인다',
    rc[0].includes('부산에서 오사카') && rc[2].includes('유니버설'),
    JSON.stringify(rc),
  );
  await page.waitForSelector('.auth-gsi .fake-gsi', { timeout: 4000 }).catch(() => {});
  const gsi = await page.evaluate(() => ({
    slots: document.querySelectorAll('.auth-card .auth-gsi').length,
    // 문장 안의 약관 링크는 버튼으로 세지 않는다
    buttons: document.querySelectorAll('.auth-card :not(p) > a, .auth-card button').length,
    terms: [...document.querySelectorAll('.auth-card p a')].map((a) => a.getAttribute('href')),
    init: window.__gsi && window.__gsi.initialize,
    look: window.__gsi && window.__gsi.renderButton.at(-1),
  }));
  ok(
    '로그인: Google 의 로그인 버튼 하나만 그린다 (계속하기 · 둥근 모양 · 한국어)',
    gsi.slots === 1 &&
      gsi.buttons === 1 &&
      gsi.init.length === 1 &&
      gsi.init[0].client_id === FLOW_ENV.VITE_GOOGLE_CLIENT_ID &&
      gsi.look.text === 'continue_with' &&
      gsi.look.shape === 'pill' &&
      gsi.look.locale === 'ko',
    JSON.stringify(gsi),
  );
  ok(
    '로그인: 이용약관과 개인정보 처리방침으로 가는 링크가 있다',
    gsi.terms.join() === '/terms,/privacy',
    JSON.stringify(gsi.terms),
  );
  await go(page, '**/signup?from=search', () => page.click('.auth-gsi .fake-gsi'), '.su-form');
  ok(
    'Google 계정으로 계속하기 → 처음 온 계정이라 백엔드가 가입시키고 회원 정보 입력으로 간다',
    at(page, '/signup?from=search') && backend.calls.includes('POST /auth/google'),
    backend.calls.join(', '),
  );
  const filled = await page.evaluate(() => ({
    mail: document.querySelector('#su-mail').value,
    nick: document.querySelector('#su-nick').value,
    header: document.querySelector('.hdr').textContent,
  }));
  ok(
    '회원 정보 입력: 로그인한 Google 계정의 이메일과 이름으로 채운다',
    filled.mail === 'traveler@example.com' &&
      filled.nick === '여행자' &&
      filled.header.includes('traveler@example.com'),
    JSON.stringify(filled),
  );
  await page.waitForTimeout(1400);
  const ALL = '.su-form .pnl-b.g10 > .chk';
  const term = (i) => page.locator('.su-form .term .chk').nth(i);
  await page.click(ALL);
  await page.waitForTimeout(100);
  ok(
    '약관 전체 동의가 모두 체크한다',
    await page.evaluate(() =>
      [...document.querySelectorAll('.su-form .term input')].every((b) => b.checked),
    ),
  );
  await term(2).click();
  await page.waitForTimeout(80);
  ok(
    '약관 하나를 풀면 전체 동의도 풀린다',
    await page.evaluate(() => !document.querySelector('.su-form .pnl-b.g10 > .chk input').checked),
  );
  await term(0).click();
  await page.waitForTimeout(80);
  await page.click('.su-form button[type="submit"]');
  await page.waitForTimeout(300);
  ok(
    '필수 약관을 풀면 가입이 넘어가지 않는다',
    at(page, '/signup?from=search') &&
      (await page.evaluate(
        () => document.querySelectorAll('.su-form .term input:invalid').length === 1,
      )),
  );
  await term(0).click();
  await page.waitForTimeout(80);
  // 실제 저장 설정에서는 관심사를 비운 채 연다: 세 개를 고른다
  for (const nth of [1, 5, 6]) {
    await page.click(`.tiles .opt:nth-child(${nth})`);
    await page.waitForTimeout(60);
  }
  const tiles = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.tiles input')];
    return { on: b.filter((x) => x.checked).length, locked: b.filter((x) => x.disabled).length };
  });
  ok(
    '관심사: 세 개를 고르면 나머지는 잠긴다',
    tiles.on === 3 && tiles.locked === 5,
    JSON.stringify(tiles),
  );
  await page.fill('#su-nick', '여행자');
  await page.waitForTimeout(60);
  // [보기]는 글을 창으로 띄운다. 키보드로 열고 Esc 로 닫아도 적던 내용이 그대로다
  await page.focus('.su-form button[aria-label="Trupass 이용약관 보기"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('dialog.mdl[open]', { timeout: 3000 }).catch(() => {});
  const legal = await page.evaluate(() => ({
    title: document.querySelector('dialog.mdl[open] h2')?.textContent,
    sections: document.querySelectorAll('dialog.mdl[open] .lgl section').length,
    inside: Boolean(document.activeElement?.closest('dialog')),
  }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  ok(
    '약관 [보기]: 키보드로 창을 열고 Esc 로 닫으면 적던 내용과 초점이 그대로다',
    legal.title === '이용약관' &&
      legal.sections > 5 &&
      legal.inside &&
      at(page, '/signup?from=search') &&
      (await page.evaluate(
        () =>
          !document.querySelector('dialog') &&
          document.querySelector('#su-nick').value === '여행자' &&
          document.querySelectorAll('.tiles input:checked').length === 3 &&
          document.activeElement?.getAttribute('aria-label') === 'Trupass 이용약관 보기',
      )),
    JSON.stringify(legal),
  );
  ok(
    '닉네임: 글자 수를 센다',
    (await page.evaluate(() => document.querySelector('.inp:has(#su-nick) .num').textContent)) ===
      '3 / 12',
  );
  // 출생 연도는 비운 채 연다: 고르지 않고 보내면 그 칸 아래에 이유를 보이고 넘어가지 않는다
  await page.click('.su-form button[type="submit"]');
  await page.waitForTimeout(200);
  ok(
    '출생 연도를 고르지 않으면 보내지 않는다',
    at(page, '/signup?from=search') &&
      (await page.textContent('#su-birth-h')) === '출생 연도를 골라 주세요.',
  );
  await page.selectOption('#su-birth', '1994');
  const mark = backend.calls.length;
  await go(page, '**/search/progress?*', () => page.click('.su-form button[type="submit"]'));
  const sent = backend.calls.slice(mark);
  ok(
    '가입 → 회원 정보를 저장하고(PUT /users/me/profile) 적어 둔 문장으로 검색을 시작해(POST /searches) 검색 중으로 간다',
    at(page, '/search/progress?searchId=1&versionNo=1') &&
      sent.indexOf('PUT /users/me/profile (토큰)') !== -1 &&
      sent.indexOf('PUT /users/me/profile (토큰)') < sent.indexOf('POST /searches (토큰)') &&
      sent.filter((c) => c === 'POST /searches (토큰)').length === 1,
    sent.join(', '),
  );
  const stages = [];
  const t0 = Date.now();
  const onProgress = () => new URL(page.url()).pathname === '/search/progress';
  for (let i = 0; i < 60 && onProgress(); i++) {
    const s = await page.evaluate(() => document.body.dataset.stage).catch(() => 'nav');
    if (s && stages[stages.length - 1] !== s) stages.push(s);
    await page.waitForTimeout(250);
  }
  await page.waitForURL('**/results?*', { timeout: 8000 }).catch(() => {});
  ok(
    '검색 중: 진행 상태대로 문장 해석 → 항공 → 숙소 → 결과 정리 뒤 결과로 넘어간다',
    at(page, '/results?searchId=1&versionNo=1') && stages.join('>') === 'parse>flight>stay>done',
    stages.join('>') + ' · ' + ((Date.now() - t0) / 1000).toFixed(1) + '초',
  );
  await page.waitForSelector('.sum .t-h1.num', { timeout: 4000 }).catch(() => {});
  await page.waitForSelector('article.fo', { timeout: 4000 }).catch(() => {});
  const api = await page.evaluate(() => ({
    sentence: document.querySelector('.rq-t .rq-s')?.textContent,
    total: document.querySelector('.sum .t-h1.num')?.textContent,
    budget: document.querySelector('.sum')?.textContent.includes('정하지 않음'),
    bar: document.querySelector('.cta-bar .t-h3.num')?.textContent,
    airlines: [...document.querySelectorAll('.fo .fo-a .t-h3')].map((e) => e.textContent),
    picked: document.querySelector('input[name="flight"]:checked')?.value,
    toggle: document.querySelector('.fo.on .fo-st .t-sm.w5')?.textContent,
    dock: document.querySelectorAll('.dock').length,
  }));
  ok(
    '결과(API): 항공권 1~3순위와 기본 조합(1순위 + 1순위)의 서버 합계 · 수정 요청 독을 보인다',
    api.sentence.includes('부산에서 오사카') &&
      api.total === '594,400원' &&
      api.bar === '594,400원' &&
      api.budget &&
      api.airlines.join(',') === '제주항공,피치항공,대한항공' &&
      api.picked === '101' &&
      api.toggle === '고른 숙소 난바 리버사이드 호텔' &&
      api.dock === 1,
    JSON.stringify(api),
  );
  // 넓은 배치가 시작되는 1200px 부터 본문이 최대 폭에 닿을 때까지는 항공권 한 줄이 가장 빠듯하다. 마지막에 원래 폭으로 돌아온다
  const gaps = {};
  for (const width of [1200, 1240, 1280, D.viewport.width]) {
    await page.setViewportSize({ ...D.viewport, width });
    gaps[width] = await legGap(page);
  }
  ok(
    '결과(API): 폭 1200 · 1240 · 1280 · 1440px 에서 소요 시간이 출발 · 도착 시각과 겹치지 않는다',
    Object.values(gaps).every((gap) => gap > 0),
    JSON.stringify(gaps),
  );
  // 1순위 항공권의 숙소를 펼쳐 2순위 숙소를 고르면 조합 바꾸기를 보내고 서버 합계로 바뀐다
  await page.click('.fo.on summary.fo-tg');
  await page.waitForTimeout(900);
  const putAt = backend.calls.length;
  await page.click('.fo.on label.sc:nth-child(2)');
  await page
    .waitForFunction(
      () => document.querySelector('.sum .t-h1.num')?.textContent === '559,000원',
      null,
      {
        timeout: 4000,
      },
    )
    .catch(() => {});
  ok(
    '결과(API): 숙소를 고르면 PUT …/combination 을 보내고 [선택한 조합] · 합계 바가 서버 금액으로 바뀐다',
    backend.calls.slice(putAt).includes('PUT /searches/1/versions/1/combination (토큰)') &&
      (await total(page)) === '559,000원' &&
      (await page.evaluate(() => document.querySelector('.cta-bar .t-h3.num')?.textContent)) ===
        '559,000원',
    backend.calls.slice(putAt).join(', '),
  );
  // 수정 요청 독: 다시 검색 → v2 검색 중 → v2 결과(검색 기록 두 줄)
  await page.click('.dock-h');
  await page.fill('.dock textarea', '숙소를 도톤보리 쪽으로 바꿔 주세요');
  await go(page, '**/search/progress?searchId=1&versionNo=2', () =>
    page.click('.dock .pbox-a .btn'),
  );
  ok(
    '수정 요청: 새 버전으로 다시 검색해 검색 중 화면으로 간다',
    at(page, '/search/progress?searchId=1&versionNo=2'),
  );
  await page.waitForURL('**/results?searchId=1&versionNo=2', { timeout: 12000 }).catch(() => {});
  await page.waitForSelector('.ver', { timeout: 4000 }).catch(() => {});
  const v2 = await page.evaluate(() => ({
    head: document.querySelector('h1')?.textContent,
    history: [...document.querySelectorAll('.ver')].map((e) => e.textContent),
  }));
  ok(
    '수정 요청: 다시 찾은 결과에 검색 기록(v2 · v1)을 보인다',
    at(page, '/results?searchId=1&versionNo=2') &&
      v2.head === '조건을 바꿔 다시 찾았습니다' &&
      v2.history.length === 2 &&
      v2.history[0].includes('도톤보리'),
    JSON.stringify(v2),
  );
  // 로그인한 채 새 검색을 다시 시작해 진행 중에 취소한다
  await page.goto(url('/search'));
  await page.focus('.ask input[name="exp"]');
  await go(page, '**/search/progress?*', () => page.keyboard.press('Enter'));
  await page
    .waitForFunction(() => document.body.dataset.stage === 'flight', null, { timeout: 4000 })
    .catch(() => {});
  const beforeCancel = backend.calls.length;
  await go(
    page,
    (u) => u.pathname === '/search',
    () => page.click('.srch-top button:has-text("검색 취소")'),
    '.home-m',
  );
  const notice = await page
    .locator('.home-m')
    .textContent()
    .catch(() => '');
  ok(
    '검색 취소: 취소 API 를 부르고 새 검색으로 돌아와 안내를 보여 준다',
    at(page, '/search') &&
      backend.calls
        .slice(beforeCancel)
        .some((c) => /^POST \/searches\/2\/versions\/1\/cancel/.test(c)) &&
      notice.includes('검색을 취소했습니다'),
    notice,
  );
  // 최근 검색: 취소한 검색은 빠지고, 끝난 검색은 가장 최신 버전(v2) 한 줄로 남는다. 누르면 그 결과를 다시 연다
  await page.waitForSelector('.hb-ls a.hb-it', { timeout: 4000 }).catch(() => {});
  const recent = await page.evaluate(() =>
    [...document.querySelectorAll('.hb-ls a.hb-it')].map((a) => ({
      href: a.getAttribute('href'),
      text: a.textContent,
    })),
  );
  const recentAt = backend.calls.length;
  await go(
    page,
    '**/results?searchId=1&versionNo=2',
    () => page.click('.hb-ls a.hb-it'),
    '.sum .t-h1.num',
  );
  ok(
    '최근 검색: 새 검색 화면의 줄을 누르면 그 검색의 결과 화면을 다시 연다',
    backend.calls.includes('GET /searches (토큰)') &&
      recent.length === 1 &&
      recent[0].href === '/results?searchId=1&versionNo=2' &&
      recent[0].text.includes('오사카') &&
      at(page, '/results?searchId=1&versionNo=2') &&
      !backend.calls.slice(recentAt).some((c) => c.startsWith('POST ')),
    JSON.stringify(recent),
  );
  // 아래는 예시 결과 화면(항공권 표 · 숙소 고르기 · 수정 요청 독)을 본다
  await page.goto(url('/results'));
  await page.waitForSelector('.fo', { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(1600);
  ok(
    '결과: 처음에는 항공권 세 줄이 모두 접혀 있다',
    await page.evaluate(() => [...document.querySelectorAll('details.fo-s')].every((d) => !d.open)),
  );
  await page.click(`${ROW('F2')} summary.fo-tg`);
  await page.waitForTimeout(1300);
  ok(
    '결과: [보기]가 두 번째 항공권의 숙소를 펼친다',
    await page.evaluate(
      (r) =>
        document.querySelector(`${r} details`).open &&
        document.querySelector(`${r} label.sc`).getBoundingClientRect().height > 40,
      ROW('F2'),
    ),
  );
  ok(
    '결과: 고르지 않은 항공권의 추가 선택은 잠겨 있다',
    await page.evaluate((r) => document.querySelector(`${r} .ax-r input`).disabled, ROW('F2')),
  );
  await page.click(STAY('F2', 'H5'));
  await page.waitForTimeout(200);
  const r1 = await page.evaluate(
    ([f1, f2]) => ({
      total: document.querySelector('.sum .t-h1.num').textContent,
      f2: document.querySelector(f2).classList.contains('on'),
      f1: document.querySelector(f1).classList.contains('on'),
      radio: document.querySelector('input[name="flight"]:checked').value,
      line: document.querySelector(`${f2} .fo-st .w5`).textContent,
      other: document.querySelector(`${f1} .fo-st .w5`).textContent,
      say: document.querySelector('.sum [role="status"]').textContent,
    }),
    [ROW('F1'), ROW('F2')],
  );
  ok(
    '결과: 숙소를 고르면 그 항공권이 선택되고 합계가 바뀐다',
    r1.total === '843,800원' &&
      r1.f2 &&
      !r1.f1 &&
      r1.radio === 'F2' &&
      r1.line === '고른 숙소 호텔 시노바즈 우에노' &&
      /^추천 숙소 3곳/.test(r1.other) &&
      /843,800원/.test(r1.say),
    JSON.stringify(r1),
  );
  await page.click(`${ROW('F2')} .ax-r .chk`);
  await page.waitForTimeout(150);
  ok('결과: 수하물 추가가 합계에 더해진다', (await total(page)) === '887,800원');
  await page.click(`${ROW('F3')} .fo-p`);
  await page.waitForTimeout(300);
  const r2 = await page.evaluate(
    ([f2, f3]) => ({
      total: document.querySelector('.sum .t-h1.num').textContent,
      radio: document.querySelector('input[name="flight"]:checked').value,
      open: document.querySelector(`${f3} details`).open,
      stay: (document.querySelector(`${f3} label.sc input:checked`) || {}).value,
      stale: document.querySelectorAll(`${f2} label.sc input:checked`).length,
    }),
    [ROW('F2'), ROW('F3')],
  );
  ok(
    '결과: 줄을 누르면 그 항공권을 고르고 같은 숙소를 이어 간다',
    r2.total === '1,207,800원' &&
      r2.radio === 'F3' &&
      r2.open &&
      r2.stay === 'H5' &&
      r2.stale === 0,
    JSON.stringify(r2),
  );
  await page.hover('.dock .dock-h');
  await page.waitForTimeout(400);
  ok(
    '독: 마우스를 올리면 올라온다',
    await page.evaluate(
      () =>
        document.querySelector('.dock').classList.contains('up') &&
        document.querySelector('.dock-h').getAttribute('aria-expanded') === 'true',
    ),
  );
  ok(
    '독: 비어 있으면 [다시 검색]이 꺼져 있다',
    (await page.getAttribute('.dock .pbox-a .btn', 'aria-disabled')) === 'true',
  );
  const ask = '숙소를 우에노역에서 더 가까운 곳으로';
  await page.click('.dock .pbox-x');
  await page.keyboard.type(ask);
  await page.waitForTimeout(150);
  ok(
    '독: 적은 글자 수를 센다',
    (await page.evaluate(() => document.querySelector('.dock .pbox-a .num').textContent)) ===
      `${ask.length} / 300`,
  );
  await go(page, '**/results?rev=2', () => page.keyboard.press('Enter'));
  ok('독: 엔터로 다시 검색한 결과로 간다', at(page, '/results?rev=2'));
  await page.waitForTimeout(600);
  ok(
    '다시 검색한 결과: 고른 항공권의 숙소가 펼쳐져 있다',
    await page.evaluate(
      ([f1, f2]) =>
        document.querySelector(`${f1} details`).open &&
        !document.querySelector(`${f2} details`).open,
      [ROW('F1'), ROW('F2')],
    ),
  );
  await ctx.close();
}

/* 2) 움직임 줄이기: 검색 중 화면이 장면만 바꾸고 결과로 넘어간다 */
if (only !== 'auto') {
  const { ctx, page } = await open({ ...D, reducedMotion: 'reduce' });
  await page.goto(url('/search/progress'));
  await page.waitForTimeout(1200);
  const s1 = await page.evaluate(() => document.body.dataset.stage);
  await page.waitForTimeout(2200);
  const s2 = await page.evaluate(() => document.body.dataset.stage).catch(() => 'nav');
  await page.waitForURL('**/results', { timeout: 6000 }).catch(() => {});
  ok(
    '움직임 줄이기: 장면만 바꾸고 결과에 닿는다',
    s1 === 'flight' && s2 === 'stay' && at(page, '/results'),
    s1 + '>' + s2,
  );
  await page.waitForSelector('.fo', { timeout: 3000 }).catch(() => {});
  ok(
    '움직임 줄이기: 항공권 줄이 바로 보인다',
    (await page.evaluate(() =>
      [...document.querySelectorAll('.fo')].map((e) => getComputedStyle(e).opacity).join(','),
    )) === '1,1,1',
  );
  await page.goto(url('/'));
  await page.waitForTimeout(300);
  ok(
    '움직임 줄이기: 흐르는 글자 멈춤 단추를 치운다',
    await page.evaluate(() => document.querySelector('.mq-x').hidden),
  );
  await ctx.close();
}

/* 3) 문장 없이 로그인 · 키보드만으로 */
if (only !== 'auto') {
  const { ctx, page } = await open(D);
  await page.goto(url('/'));
  await page.waitForTimeout(300);
  await go(page, '**/login', () => page.click('.lp-top a:has-text("로그인")'), '.auth-h');
  ok(
    '문장 없이 로그인: 적어 둔 조건 대신 시작 안내를 보여 준다',
    await page.evaluate(
      () =>
        !document.querySelector('.rc') &&
        document.querySelector('.auth-h').textContent.includes('Trupass에서 시작하세요'),
    ),
  );
  await page.goto(url('/'));
  await page.waitForTimeout(300);
  await page.focus('.lp-top a.cta');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2600);
  const st = await svc(page);
  ok(
    '키보드: [검색 시작]에서 엔터 → 항공 문장 칸',
    st.on === '0' && st.focus === 'flight',
    JSON.stringify(st),
  );
  await page.keyboard.type('삿포로 1월 말');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);
  await go(page, '**/login?from=search', () => page.keyboard.press('Enter'), '.rc');
  await page.waitForTimeout(200);
  const rc = await page.evaluate(() =>
    [...document.querySelectorAll('.rc .v')].map((e) => e.textContent),
  );
  ok(
    '일부만 적으면 나머지는 "적지 않았습니다"로 보인다',
    rc[0] === '삿포로 1월 말' && rc[1] === '적지 않았습니다' && rc[2] === '적지 않았습니다',
    JSON.stringify(rc),
  );
  // [문장 다시 적기]로 돌아오면 첫 질문 자리에서 시작한다
  await go(page, '**/#search', () => page.click('.rc-e'), '.lp-svc');
  await page.waitForTimeout(1200);
  const back = await svc(page);
  ok(
    '로그인의 [문장 다시 적기] → 랜딩의 항공 문장 칸',
    back.on === '0' &&
      back.focus === 'flight' &&
      (await page.inputValue('.lp-svc input[name="flight"]')) === '삿포로 1월 말',
    JSON.stringify(back),
  );
  // Tab 으로 내려가다 문장 칸에 닿으면(아직 창이 커지기 전) 그 질문 자리로 스크롤해 보여 준다
  await page.evaluate(() => sessionStorage.clear());
  await page.goto(url('/'));
  await page.waitForTimeout(300);
  await page.focus('.mq-x');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(1900);
  const tab = await page.evaluate(() => {
    const s = document.querySelector('.lp-svc');
    const el = document.activeElement;
    const r = el.getBoundingClientRect();
    return {
      name: el.name,
      live: s.classList.contains('live'),
      on: s.dataset.on,
      ui: +getComputedStyle(document.querySelector('.svc-ui')).opacity,
      inView: r.top > 0 && r.bottom < innerHeight,
    };
  });
  ok(
    '키보드: Tab 으로 문장 칸에 닿으면 그 자리가 화면에 나타난다',
    tab.name === 'flight' && tab.live && tab.on === '0' && tab.ui > 0.95 && tab.inView,
    JSON.stringify(tab),
  );
  await toStop(page, 'svc', 0);
  await page.waitForTimeout(700);
  await page.click('.mq-x');
  await page.waitForTimeout(80);
  const mq = await page.evaluate(() => ({
    paused: document.querySelector('.lp-svc').classList.contains('mq-paused'),
    pressed: document.querySelector('.mq-x').getAttribute('aria-pressed'),
    state: getComputedStyle(document.querySelector('.mq-t')).animationPlayState,
  }));
  ok(
    '흐르는 글자: 단추로 멈춘다',
    mq.paused && mq.pressed === 'true' && mq.state === 'paused',
    JSON.stringify(mq),
  );
  // 독: 키보드로 열고 닫는다
  await page.goto(url('/results'));
  await page.waitForTimeout(1500);
  await page.focus('.dock-h');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(350);
  const k1 = await page.evaluate(() => ({
    up: document.querySelector('.dock').classList.contains('up'),
    focus: document.activeElement.className,
  }));
  ok(
    '독: 머리줄에서 엔터를 누르면 올라오고 입력 칸에 커서가 간다',
    k1.up && /pbox-x/.test(k1.focus),
    JSON.stringify(k1),
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const k2 = await page.evaluate(() => ({
    up: document.querySelector('.dock').classList.contains('up'),
    focus: document.activeElement.className,
    exp: document.querySelector('.dock-h').getAttribute('aria-expanded'),
  }));
  ok(
    '독: 빈 채로 Esc 를 누르면 내려가고 초점이 머리줄로 돌아온다',
    !k2.up && /dock-h/.test(k2.focus) && k2.exp === 'false',
    JSON.stringify(k2),
  );
  // 결과: 키보드로 항공권과 숙소를 고른다
  await page.focus('input[name="flight"]:checked');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  const k3 = await page.evaluate(
    (f2) => ({
      radio: document.querySelector('input[name="flight"]:checked').value,
      total: document.querySelector('.sum .t-h1.num').textContent,
      open: document.querySelector(`${f2} details`).open,
    }),
    ROW('F2'),
  );
  ok(
    '결과: 방향키로 항공권을 바꾸면 합계가 따라 바뀐다',
    k3.radio === 'F2' && k3.total === '736,400원' && k3.open,
    JSON.stringify(k3),
  );
  await ctx.close();
}

/* 4) 모바일 폭 · 터치 */
if (only !== 'auto') {
  const { ctx, page } = await open({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await page.goto(url('/'));
  await page.waitForTimeout(300);
  await page.tap('.lp-top a.cta');
  await page.waitForTimeout(2600);
  await page.keyboard.type('오사카 주말 2박');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2200);
  ok(
    '모바일: 엔터로 숙소 문장 칸으로 넘어간다',
    (await page.evaluate(() => document.querySelector('.lp-svc').dataset.on)) === '1',
  );
  await page.goto(url('/results'));
  await page.waitForTimeout(1500);
  await page.tap(`${ROW('F3')} summary.fo-tg`);
  await page.waitForTimeout(1300);
  await page.tap(STAY('F3', 'H6'));
  await page.waitForTimeout(200);
  ok(
    '모바일: 숙소를 고르면 아래 합계 바가 바뀐다',
    (await page.evaluate(() => document.querySelector('.cta-bar .t-h3.num').textContent)) ===
      '1,010,400원',
  );
  const wide = await spills(page);
  ok('모바일: 가로 넘침이 없다', wide.length === 0, wide.join(' | '));
  // 약관 화면: 로그인하지 않은 채 주소로 바로 연다
  const legal = [];
  for (const path of ['/terms', '/privacy', '/terms/payment', '/terms/marketing']) {
    await page.goto(url(path));
    await page.waitForSelector('article .lgl section', { timeout: 4000 }).catch(() => {});
    legal.push({
      at: new URL(page.url()).pathname,
      title: await page.textContent('h1').catch(() => ''),
      over: await spills(page),
    });
  }
  ok(
    '모바일: 약관 네 개가 로그인 없이 열리고 가로 넘침이 없다',
    legal.map((x) => x.at).join() === '/terms,/privacy,/terms/payment,/terms/marketing' &&
      legal.map((x) => x.title).join() ===
        '이용약관,개인정보 처리방침,전자금융거래 이용약관,마케팅 정보 수신' &&
      legal.every((x) => x.over.length === 0),
    JSON.stringify(legal),
  );
  // 결제는 등록한 카드로 백엔드가 한다. 토스 결제창이 돌아오던 주소는 이제 없다
  const dead = [];
  for (const path of [
    '/payments/success?paymentKey=x&orderId=y&amount=1',
    '/payments/fail?code=X',
  ]) {
    await page.goto(url(path));
    dead.push(await page.textContent('main', { timeout: 4000 }).catch(() => ''));
  }
  ok(
    '쓰지 않는 결제 주소를 열면 없는 주소라고 알린다 (개발용 문구가 보이지 않는다)',
    dead.every((text) => text.includes('페이지를 찾을 수 없습니다') && !text.includes('TODO')),
    dead.join(' | '),
  );
  await page.goto(url('/results'));
  await page.waitForTimeout(900);
  await page.tap('.dock-h');
  await page.waitForTimeout(500);
  ok(
    '모바일: 독 머리줄을 누르면 올라온 채로 있다',
    await page.evaluate(() => document.querySelector('.dock').classList.contains('up')),
  );
  await ctx.close();
}

/* 5) 장소 → 결제 권한 → 결제 확인 → 진행 → 완료 → 내 여행 → 새 검색 */
if (only !== 'auto') {
  const { ctx, page } = await open(D);
  await page.goto(url('/places'));
  await page.waitForTimeout(300);
  await go(page, '**/pay/mandate', () => page.click('.sum .btn.pri'));
  await page.waitForURL('**/login', { timeout: 4000 }).catch(() => {});
  ok('로그인하지 않고 결제 권한 등록으로 가면 로그인 화면으로 간다', at(page, '/login'));
  await page.waitForSelector('.auth-gsi .fake-gsi', { timeout: 4000 }).catch(() => {});
  await go(page, '**/search', () => page.click('.auth-gsi .fake-gsi'), '.ask');
  // 1) 에서 끝낸 검색의 2버전을 이어서 결제한다
  const KEY = '?searchId=1&versionNo=2';
  const mapInfoCalls = () => backend.calls.filter((c) => c.includes('/places/map-info')).length;
  await page.goto(url(`/places${KEY}`));
  await page.waitForSelector('#place-1 .g-facts', { timeout: 6000 }).catch(() => {});
  const lines = await page.evaluate(() =>
    [1, 2, 3].map((no) => document.querySelector(`#place-${no} .pc-m`)?.textContent ?? ''),
  );
  const notice = await page.locator('.pn-n:has-text("도보 경로는 베타 버전")').count();
  ok(
    '추천 장소: 평점과 실제 도보 시간을 출처와 함께 적고, 찾지 못한 곳은 어림값으로 둔다',
    /도보 13분 \(920m\).*4\.5.*9,214.*Google Maps/.test(lines[0]) &&
      /도보 24분 \(1\.7km\)Google Maps/.test(lines[1]) &&
      lines[2].startsWith('도보 약 5분 (300m)') &&
      !lines[2].includes('Google Maps') &&
      notice === 2,
    `${lines.join(' | ')} | 안내 ${notice}`,
  );
  await page.focus('#place-1 .g-facts a');
  ok(
    '추천 장소: 평점은 새 탭으로 여는 그 장소의 Google 지도 링크다',
    await page.evaluate(() => {
      const a = document.activeElement;
      return a.href === 'https://maps.google.com/?cid=1' && a.target === '_blank';
    }),
  );
  await page.setViewportSize({ width: 360, height: 800 });
  const placeWide = await spills(page);
  ok('추천 장소: 360px 폭에서 넘치지 않는다', placeWide.length === 0, placeWide.join(' | '));
  await page.setViewportSize(D.viewport);
  // 다른 탭에 갔다가 돌아온 것처럼 한다. 유료 호출이라 다시 부르지 않아야 한다
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
  });
  await page.waitForTimeout(300);
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
  );
  ok(
    '추천 장소: 평점과 도보 시간은 한 번만 부르고 브라우저 저장소에 남기지 않는다',
    mapInfoCalls() === 1 && !stored.includes('9214') && !stored.includes('920m'),
    `${mapInfoCalls()}번`,
  );
  await go(page, '**/pay/mandate?**', () => page.click('.sum .btn.pri'), '.su-form');
  ok('장소 → 결제 권한 등록 (검색 번호를 이어 준다)', at(page, `/pay/mandate${KEY}`));
  await page.click('button:has-text("서명할 내용 확인")');
  const doc = await page
    .waitForSelector('.two-r:has-text("권한 증명서"):has(button)', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '결제 권한 등록: 서버가 만든 권한 증명서를 서명 전에 보여 준다',
    doc.includes('목업카드 ···· 4821') &&
      doc.includes('2,000,000원') &&
      // 가짜 백엔드는 오늘부터 1년을 유효기간으로 준다
      doc.includes(`${mandateTerm().validUntil.replaceAll('-', '.')}까지`),
    doc,
  );
  // [내용 수정]이 제출 버튼 자리에 있어, 누르는 사이 폼이 다시 제출되지 않는지 본다
  await page.click('button:has-text("내용 수정")');
  await page.waitForTimeout(500);
  ok(
    '결제 권한 등록: [내용 수정]을 누르면 다시 고칠 수 있다',
    (await page.isEnabled('#md-per')) &&
      (await page.locator('button:has-text("패스키로 서명하고 등록")').count()) === 0,
  );
  await page.click('button:has-text("서명할 내용 확인")');
  await page.evaluate(fakePasskey, 1);
  await page.click('button:has-text("패스키로 서명하고 등록")');
  await page.waitForSelector('.two-r [role="alert"]', { timeout: 4000 }).catch(() => {});
  ok(
    '결제 권한 등록: 패스키 창을 닫으면 등록하지 않고 다시 서명할 수 있다',
    at(page, `/pay/mandate${KEY}`) &&
      (await page.isEnabled('button:has-text("패스키로 서명하고 등록")')),
  );
  await go(page, '**/pay/checkout?**', () =>
    page.click('button:has-text("패스키로 서명하고 등록")'),
  );
  ok('결제 권한 등록 → 결제 확인', at(page, `/pay/checkout${KEY}`));
  const checked = await page
    .waitForSelector('.pnl:has-text("결제 권한 검증") .vt', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '결제 확인: 등록한 결제 권한의 한도를 보여 주고, 금액을 확인하기 전에는 대조하지 않는다',
    checked.includes('2,000,000원') &&
      checked.includes('5,000,000원') &&
      checked.includes('금액 확인 전'),
    checked,
  );
  await page.click('button:has-text("권한 보기")');
  const cert = await page
    .waitForSelector('[role="region"][aria-label="권한 증명서"]', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '결제 확인: [권한 보기]를 누르면 서버에서 받은 권한 증명서를 펼친다',
    cert.includes('목업카드 ···· 4821') && cert.includes('"holderName": "여행자"'),
    cert,
  );
  const quote = 'button:has-text("결제 금액 확인")';
  ok(
    '결제 확인: 여행자와 동의를 채우기 전에는 금액을 확인할 수 없다',
    await page.isDisabled(quote),
  );
  await page.click('button:has-text("고르기 · 수정")');
  await page
    .getByRole('dialog')
    .getByRole('checkbox', { name: 'KIM MINSU 선택' })
    .check({ force: true, timeout: 4000 });
  await page.getByRole('dialog').getByRole('button', { name: '완료' }).click({ timeout: 4000 });
  // 사람처럼 이름표를 누른다 (input 은 화면에서 숨겨져 있다)
  for (const term of await page.locator('main label.chk').all()) await term.click();
  const before = backend.calls.length;
  await page.dblclick(quote);
  const priced = await page
    .waitForSelector('.pnl:has(#pay-amount-h):has-text("승인 마감까지")', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '결제 확인: 서버가 확정한 항목별 금액 · 합계 · 카드 · 승인 마감을 보여 준다',
    ['318,000원', '276,400원', '594,400원', '목업카드 ···· 4821'].every((t) => priced.includes(t)),
    priced,
  );
  const pax = await page.textContent('.pnl:has(#pay-pax-h)');
  ok(
    '결제 확인: 여권 만료일이 가까운 여행자를 알리고, 승인은 막지 않는다',
    pax.includes('여권 만료일 가까움') &&
      pax.includes('KIM MINSU 님의 여권 만료일이 가깝습니다') &&
      !pax.includes('HONG GILDONG 님') &&
      (await page.isEnabled('button:has-text("패스키로 승인하고 결제")')),
    pax,
  );
  const drafts = () =>
    backend.calls.slice(before).filter((c) => c === 'POST /checkouts (토큰)').length;
  ok('결제 확인: 두 번 눌러도 주문 초안은 하나만 만든다', drafts() === 1, `${drafts()}번`);
  ok(
    '결제 확인: 금액을 확인하면 주소에 주문 번호를 적는다',
    at(page, `/pay/checkout${KEY}&checkoutId=1`),
    page.url(),
  );
  await page.reload();
  const resumed = await page
    .waitForSelector('.pnl:has(#pay-amount-h):has-text("승인 마감까지")', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '결제 확인: 새로고침해도 새 주문을 만들지 않고 확인한 금액 · 여행자 · 동의로 이어진다',
    ['318,000원', '276,400원', '594,400원', '목업카드 ···· 4821'].every((t) =>
      resumed.includes(t),
    ) &&
      drafts() === 1 &&
      (await page.textContent('.pnl:has(#pay-pax-h)')).includes('KIM MINSU') &&
      (await page.locator('main label.chk input:not(:checked)').count()) === 0 &&
      (await page.isEnabled('button:has-text("패스키로 승인하고 결제")')),
    resumed,
  );
  await page.evaluate(fakePasskey, 0);
  await go(page, '**/pay/processing?**', () =>
    page.click('button:has-text("패스키로 승인하고 결제")'),
  );
  ok(
    '결제 확인 → 결제 진행: 주소에 주문 번호와 검색 번호만 싣는다',
    at(page, '/pay/processing?checkoutId=1&searchId=1&versionNo=2'),
    page.url(),
  );
  const named = await page
    .waitForSelector('.pt-t', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok('결제 진행: 판매자별 상품 이름을 보여 준다', named.includes('제주항공 7C 1351'), named);
  await page.reload();
  const reopened = await page
    .waitForSelector('.pt-t', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '결제 진행: 새로고침해도 상품 이름과 함께 이어서 본다',
    reopened.includes('제주항공 7C 1351') && reopened.includes('276,400원'),
    reopened,
  );
  await page.waitForURL('**/pay/complete?**', { timeout: 9000 }).catch(() => {});
  ok('결제 진행 → 결제 완료 (자동)', at(page, '/pay/complete?checkoutId=1'), page.url());
  const paid = await page
    .waitForSelector('main:has-text("결제가 완료되었습니다"):has-text("예약번호")', {
      timeout: 4000,
    })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '결제 완료: 주문번호 · 예약번호 · 결제 금액을 내 여행에서 읽어 보여 주고, 예시 예약 내역은 두지 않는다',
    /주문번호 TP-\d{8}-0001/.test(paid) &&
      ['예약번호 MRA-000001', '예약번호 MRB-000001', '318,000원', '594,400원'].every((t) =>
        paid.includes(t),
      ) &&
      !/TP-20261110|7K2M9Q|user@example\.com|발송 완료/.test(paid),
    paid,
  );
  // 방금 끝난 주문의 메일은 보내는 중이다. 화면이 스스로 다시 읽어 보낸 것으로 바꾼다
  const mailBox = '.pnl:has(h2:has-text("예약 확정 메일"))';
  const resend = 'button:has-text("메일 다시 보내기")';
  const sending = await page
    .waitForSelector(`${mailBox}:has-text("보내는 중입니다")`, { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  const locked = await page.isDisabled(`${mailBox} ${resend}`).catch(() => false);
  const mailed = await page
    .waitForSelector(`${mailBox}:has-text("에 보냈습니다")`, { timeout: 9000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '결제 완료: 확정 메일은 보내는 중에서 보낸 것으로 스스로 바뀌고, 보내는 중에는 다시 보내지 못한다',
    sending.includes('traveler@example.com') &&
      locked &&
      /traveler@example\.com 주소로 \d{4}\.\d{2}\.\d{2} \d{2}:\d{2}에 보냈습니다/.test(mailed) &&
      mailed.includes('스팸함'),
    `${sending} / ${mailed}`,
  );
  /** 누르면 저장되는 파일의 이름과 앞 글자 */
  const saveBy = async (selector, letters = 5) => {
    const [file] = await Promise.all([
      page.waitForEvent('download', { timeout: 6000 }).catch(() => null),
      page.click(selector, { timeout: 4000 }),
    ]);
    const path = await file?.path().catch(() => null);
    return file && path
      ? `${file.suggestedFilename()} ${readFileSync(path, 'latin1').slice(0, letters)}`
      : '';
  };
  const orderNo = /TP-\d{8}-0001/.exec(paid)?.[0];
  const all = await saveBy(`${mailBox} button:has-text("모두 PDF로 받기")`);
  ok('결제 완료: 모든 문서를 한 PDF 로 저장한다', all === `trupass-${orderNo}.pdf %PDF-`, all);
  const approvals = backend.calls.filter((c) => c === 'POST /checkouts/1/approve (토큰)');
  ok('결제: 승인은 한 번만 보낸다', approvals.length === 1);
  await go(
    page,
    '**/trips/1',
    () => page.click('main a.btn:has-text("내 여행에서 일정 보기")'),
    '.tl-d',
  );
  const one = await page.textContent('main');
  await page.waitForSelector('#docs .doc', { timeout: 4000 }).catch(() => {});
  ok(
    '결제 완료 → 그 여행의 일정 (항공 시각은 공항 현지 시각 그대로)',
    at(page, '/trips/1') &&
      ['오사카 2박 3일', '19:05 → 20:30', '김해 (PUS) → 간사이 (KIX)', '자유 일정'].every((t) =>
        one.includes(t),
      ),
    one,
  );
  const receipt = await saveBy('#docs button[aria-label="결제 영수증 PDF로 받기"]');
  const stay = await saveBy('#docs button[aria-label="숙소 예약 확정서 PDF로 받기"]');
  ok(
    '문서함: 문서 하나를 서버가 준 이름의 PDF 로 저장한다',
    receipt === `trupass-${orderNo}-receipt.pdf %PDF-` &&
      stay === `trupass-${orderNo}-stay.pdf %PDF-`,
    `${receipt} / ${stay}`,
  );
  const ics = await saveBy('main button:has-text("캘린더에 담기")', 15);
  const kept = await page
    .waitForSelector('main [role="status"]:has-text("캘린더 파일을 받았습니다")', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '여행 상세: 캘린더 파일을 받고, 담았다고는 하지 않는다',
    ics === `trupass-${orderNo}.ics BEGIN:VCALENDAR` && kept.includes('열면 캘린더에 담을 수 있'),
    `${ics} / ${kept}`,
  );
  // 일정 공유: 창을 여는 것으로는 만들지 않는다. 받은 사람은 다른 브라우저에서 로그인 없이 본다
  await page.click('main button:has-text("일정 공유")');
  const make = 'dialog[open] button:has-text("링크 만들기")';
  await page.waitForSelector(make, { timeout: 4000 });
  const sharePosts = () => backend.calls.filter((c) => c === 'POST /trips/1/share (토큰)').length;
  const opened = sharePosts();
  await page.click(make);
  const link = await page
    .waitForSelector('dialog[open] input[aria-label="공유 주소"]', { timeout: 4000 })
    .then((el) => el.inputValue())
    .catch(() => '');
  const token = link.split('/shared/')[1] ?? '';
  ok(
    '일정 공유: 창을 여는 것으로는 만들지 않고, 누르면 주소를 준다',
    opened === 0 && sharePosts() === 1 && link === url(`/shared/${token}`) && token.length === 43,
    `${opened} → ${sharePosts()}번 ${link.length}자`,
  );
  const guest = await open({ viewport: { width: 360, height: 780 } });
  const leaks = []; // 공유 주소가 실린 요청. 그 화면과 일정을 묻는 API 말고는 없어야 한다
  guest.ctx.on('request', (r) => {
    const sent = [r.url(), r.headers().referer, r.postData()].join(' ');
    if (sent.includes(token)) leaks.push(r.url().replace(token, '…'));
  });
  const sharedHead = (await guest.page.goto(link)).headers();
  const sharedText = await guest.page
    .waitForSelector('main:has(.tl-d)', { timeout: 6000 })
    .then((el) => el.textContent())
    .catch(() => '');
  const sharedMeta = await guest.page.evaluate(() =>
    ['robots', 'referrer'].map((n) =>
      [...document.querySelectorAll(`meta[name="${n}"]`)].map((m) => m.content).join(),
    ),
  );
  const sharedSpills = await spills(guest.page);
  ok(
    '공유받은 일정: 로그인 없이 항공편 · 숙소 · 날짜를 보고, 테스트 예약이라고 알린다. 예약번호와 금액은 없다',
    ['오사카 2박 3일', '19:05 → 20:30', '테스트 예약입니다', '공항 현지 시각'].every((t) =>
      sharedText.includes(t),
    ) &&
      !/원|예약번호|PDF|예약 취소/.test(sharedText) &&
      !sharedText.includes(orderNo) &&
      sharedSpills.length === 0,
    `${sharedText} ${JSON.stringify(sharedSpills)}`,
  );
  const viewed = backend.calls.filter((c) => c.startsWith('GET /shared-trips/'));
  // 배포 머리글(vercel.json)은 직접 띄운 미리보기 서버에만 붙인다. --base 로 준 서버에 머리글이 없으면
  // 메타가 붙기 전에 부른 그 서버의 파일에는 주소가 실린다. 다른 곳으로 나가는 것만 본다
  const deployed = !arg('base');
  const allowed = leaks.filter((u) => /\/shared(-trips)?\/…$/.test(u));
  const leaked = leaks.filter(
    (u) => !allowed.includes(u) && (deployed || !u.startsWith(`${server.base}/`)),
  );
  ok(
    '공유받은 일정: 토큰 없이 묻고, 주소를 다른 곳에 보내지 않으며 검색에 걸리지 않게 한다',
    // 개발 서버는 StrictMode 가 화면을 한 번 더 붙여 두 번 묻는다
    (deployed ? viewed.length === 1 : viewed.length > 0) &&
      !viewed.some((c) => c.includes('(토큰)')) &&
      allowed.length === 1 + viewed.length &&
      leaked.length === 0 &&
      sharedMeta[0].includes('noindex') &&
      sharedMeta[1] === 'no-referrer' &&
      (!deployed ||
        (sharedHead['referrer-policy'] === 'no-referrer' &&
          sharedHead['x-robots-tag'] === 'noindex' &&
          sharedHead['content-security-policy'] !== undefined)),
    JSON.stringify({ viewed: viewed.length, leaks, sharedMeta, sharedHead }),
  );
  await page.click('dialog[open] button:has-text("공유 끊기")');
  await page.click('dialog[open] button:has-text("끊고 링크 닫기")');
  await page
    .waitForSelector('dialog[open] [role="status"]:has-text("공유를 끊었습니다")', {
      timeout: 4000,
    })
    .catch(() => {});
  await guest.page.reload();
  const closedText = await guest.page
    .waitForSelector('main [role="alert"]', { timeout: 6000 })
    .then(() => guest.page.textContent('main'))
    .catch(() => '');
  ok(
    '일정 공유: 끊으면 이미 보낸 링크가 바로 닫힌다',
    closedText === '공유받은 일정공유가 끝났거나 없는 일정입니다.',
    closedText,
  );
  await guest.ctx.close();
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[open]', { state: 'detached', timeout: 4000 }).catch(() => {});
  await page.dblclick(`#docs ${resend}`, { timeout: 4000 }).catch(() => {});
  const again = await page
    .waitForSelector('#docs:has-text("보내는 중입니다")', { timeout: 4000 })
    .then(() => page.waitForSelector('#docs:has-text("에 보냈습니다")', { timeout: 9000 }))
    .then((el) => el.textContent())
    .catch(() => '');
  const resends = backend.calls.filter((c) => c === 'POST /trips/1/documents/mail (토큰)');
  ok(
    '문서함: 메일 다시 보내기는 두 번 눌러도 한 번만 보내고, 결과가 나오면 바뀐다',
    resends.length === 1 && again.includes('traveler@example.com'),
    `${resends.length}번 ${again}`,
  );
  await go(
    page,
    '**/trips',
    () => page.click('.hdr .nav a[href="/trips"]'),
    'main:has-text("다가오는 여행 1건") .tl-d',
  );
  await page.waitForSelector('#docs .doc', { timeout: 4000 }).catch(() => {});
  const tr = await page.evaluate(() => ({
    cur: (document.querySelector('.hdr .nav a[aria-current="page"]') || {}).textContent,
    days: document.querySelectorAll('.tl-d').length,
    docs: document.querySelectorAll('#docs .doc').length,
    places: document.querySelector('.tl a')?.getAttribute('href'),
    text: document.querySelector('main').textContent,
    // 메일을 보낸 시각은 몇 시든 될 수 있다. 예시의 체크인 시각은 문서함을 뺀 곳에서만 찾는다
    checkIn: document
      .querySelector('main')
      .textContent.replace(document.querySelector('#docs')?.textContent ?? '', '')
      .includes('15:00'),
  }));
  ok(
    '상단 메뉴 → 내 여행 (방금 결제한 여행의 날짜별 일정. 문서함이 함께 있고, 서버에 없는 체크인 시각과 예시 값은 두지 않는다)',
    at(page, '/trips') &&
      tr.cur === '내 여행' &&
      tr.days === 3 &&
      tr.docs === 3 &&
      tr.text.includes('다가오는 여행 1건') &&
      !tr.checkIn &&
      !/TP-20261110|7K2M9Q|user@example\.com|e-티켓/.test(tr.text),
    JSON.stringify(tr),
  );
  ok(
    '내 여행: 자유 일정에서 그 검색의 추천 장소로 간다',
    tr.places === '/places?searchId=1&versionNo=2',
    tr.places,
  );
  backend.remindTomorrow(1);
  // 예약 취소: 견적을 본 뒤 패스키로 확인하고 취소한다. 결과는 그 여행의 화면이 스스로 다시 읽어 보여 준다
  await page.evaluate(fakePasskey, 0);
  await page.click('section:has(h2:has-text("예약 취소")) button');
  const quoteText = await page
    .waitForSelector('dialog[open]:has-text("돌려받을 금액") tbody tr', { timeout: 4000 })
    .then(() => page.textContent('dialog[open]'))
    .catch(() => '');
  const early = backend.calls.filter((c) => c.startsWith('POST /checkouts/1/cancellation'));
  ok(
    '예약 취소: 항목마다 결제 금액 · 수수료 · 돌려받을 금액을 먼저 보여 주고, 확인하기 전에는 보내지 않는다',
    ['318,000원', '31,800원', '286,200원', '27,640원', '534,960원', '되돌릴 수 없습니다'].every(
      (t) => quoteText.includes(t),
    ) && early.length === 0,
    quoteText,
  );
  await page.dblclick('dialog[open] button:has-text("예약 취소")', { timeout: 4000 });
  const cancelling = await page
    .waitForSelector('main:has-text("예약을 취소하고 있습니다")', { timeout: 6000 })
    .then((el) => el.textContent())
    .catch(() => '');
  const watched = await page.evaluate(() =>
    document.activeElement?.textContent?.includes('예약을 취소하고 있습니다'),
  );
  const cancels = backend.calls.filter((c) => c === 'POST /checkouts/1/cancellation (토큰)');
  ok(
    '예약 취소: 두 번 눌러도 한 번만 보내고, 취소하는 동안 화면을 닫아도 된다고 알린다',
    cancels.length === 1 &&
      at(page, '/trips/1') &&
      watched &&
      cancelling.includes('이 화면을 닫아도 취소는 계속됩니다') &&
      cancelling.includes('지금은 문서를 받을 수 없습니다') &&
      !cancelling.includes('캘린더에 담기') &&
      !cancelling.includes('일정 공유') &&
      !cancelling.includes('예약 확정') &&
      !cancelling.includes('예약을 취소했습니다'),
    `${cancels.length}번 ${watched} ${page.url()} ${cancelling}`,
  );
  const cancelled = await page
    .waitForSelector('main:has-text("예약을 취소했습니다"):has-text("취소 수수료")', {
      timeout: 9000,
    })
    .then(() => page.waitForSelector('#docs .doc', { timeout: 4000 }))
    .then(() => page.textContent('main'))
    .catch(() => '');
  const left = await page.locator('#docs .doc').count();
  ok(
    '예약 취소: 끝나면 환불 금액과 시각을 보여 주고, 문서함에는 영수증만 남긴다',
    ['534,960원', '59,440원', '카드사에 따라 며칠', '취소됨', '예약 취소 메일'].every((t) =>
      cancelled.includes(t),
    ) &&
      left === 1 &&
      !cancelled.includes('모두 PDF로 받기'),
    `${left}건 ${cancelled}`,
  );
  await go(
    page,
    '**/trips',
    () => page.click('.hdr .nav a[href="/trips"]'),
    'main:has-text("취소한 여행")',
  );
  const past = await page.textContent('section:has(h2:has-text("취소한 여행"))');
  ok(
    '내 여행: 취소한 여행은 따로 둔다',
    past.includes('오사카 2박 3일') && past.includes('취소됨'),
    past,
  );
  // 결제 내역: 취소한 예약도 남고, 여행과 영수증으로 이어진다
  await go(
    page,
    '**/payments',
    () => page.click('.hdr .nav a[href="/payments"]'),
    'main:has-text("주문번호")',
  );
  const history = await page.textContent('section[aria-label="결제 목록"]');
  const [proof] = await Promise.all([
    page.waitForEvent('download', { timeout: 6000 }).catch(() => null),
    page.click('main button:has-text("영수증 받기")'),
  ]);
  ok(
    '결제 내역: 결제한 금액 · 돌려받은 금액 · 카드를 보여 주고 영수증을 받는다',
    ['594,400원', '환불 534,960원', '수수료를 뺀 환불', '4821'].every((t) => history.includes(t)) &&
      (await page.getAttribute('main .pay-row a', 'href')) === '/trips/1' &&
      /^trupass-TP-\d{8}-0001-receipt\.pdf$/.test(proof?.suggestedFilename() ?? ''),
    `${proof?.suggestedFilename()} ${history}`,
  );
  // 알림: 종에 읽지 않은 수가 있고, 목록을 보면 읽은 것이 된다
  const BELL = '.hdr a[href="/notifications"]';
  const rung = await page
    .waitForSelector(`${BELL}[aria-label="알림, 읽지 않은 알림 3건"]`, { timeout: 4000 })
    .then(() => page.textContent('.bell-n'))
    .catch(() => '');
  await go(
    page,
    '**/notifications',
    () => page.click(BELL),
    'main:has-text("예약을 취소했습니다")',
  );
  const notices = await page.locator('section[aria-label="알림 목록"] li').allTextContents();
  const quiet = await page
    .waitForSelector(`${BELL}[aria-label="알림"]`, { timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  const reads = backend.calls.filter((c) => c === 'POST /notifications/read (토큰)');
  ok(
    '알림: 종에 읽지 않은 수를 보여 주고, 목록을 보여 준 뒤 한 번만 읽음으로 바꾼다',
    rung === '3' &&
      notices.length === 3 &&
      notices[0].includes('예약을 취소했습니다') &&
      notices[2].includes('예약이 확정됐습니다') &&
      notices.every((t) => t.includes('새 알림')) &&
      quiet &&
      reads.length === 1,
    `${rung} ${quiet} ${reads.length}번 ${notices.join(' | ')}`,
  );
  ok(
    '알림: 출발 하루 전 안내는 받은 날에만 내일이라고 하고, 메일을 보냈다고 하지 않는다',
    /여행이 내일 시작됩니다(새 알림)?오사카 2박 3일/.test(notices[1] ?? '') &&
      !notices[1].includes('메일'),
    notices[1],
  );
  await go(
    page,
    '**/trips/1',
    () => page.click('section[aria-label="알림 목록"] a >> nth=0'),
    'main:has-text("예약을 취소했습니다")',
  );
  ok('알림 → 그 여행', at(page, '/trips/1'));
  await go(page, '**/search', () => page.click('main a.btn:has-text("새 검색")'), '.ask');
  ok('내 여행 → 새 검색', at(page, '/search'));
  const box = await page
    .waitForSelector('.hb:has-text("결제 권한"):has-text("등록됨")', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '새 검색: 등록한 결제 권한의 한도와 유효기간을 보여 준다',
    box.includes('1회 2,000,000원') &&
      box.includes(`${mandateTerm().validUntil.replaceAll('-', '.')}까지`) &&
      !box.includes('지금 등록'),
    box,
  );
  await page.focus('.ask input[name="flight"]');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  ok(
    '새 검색: 엔터로 다음 문장 칸에 커서가 간다',
    (await page.evaluate(() => document.activeElement && document.activeElement.name)) === 'stay',
  );
  await page.goto(url(`/places${KEY}`));
  await go(page, '**/pay/checkout?**', () => page.click('.sum .btn.pri'));
  ok(
    '결제 권한이 있으면 [이 조합으로 결제]가 등록 화면을 건너뛰고 결제 확인으로 간다',
    at(page, `/pay/checkout${KEY}`),
  );
  await page.goto(url('/account/payment-methods'));
  await page.click('button[aria-label="결제 권한 폐기"]');
  await page.click('button:has-text("폐기 확인")');
  const revoked = await page
    .waitForSelector(
      'section[aria-label="결제 권한"]:has-text("폐기했습니다"):has-text("미등록")',
      {
        timeout: 4000,
      },
    )
    .then((el) => el.textContent())
    .catch(() => '');
  ok('결제수단 관리: 한 번 더 묻고 결제 권한을 폐기한다', revoked !== '', revoked);
  await go(
    page,
    '**/pay/mandate',
    () => page.click('section[aria-label="결제 권한"] a:has-text("결제 권한 등록")'),
    '.su-form',
  );
  const PERMIT = 'section[aria-label="결제 권한"]';
  const permitIs = (text) =>
    page
      .waitForSelector(`${PERMIT}:has-text("${text}")`, { timeout: 4000 })
      .then((el) => el.textContent())
      .catch(() => '');
  await page.evaluate(fakePasskey, 0);
  await page.click('button:has-text("서명할 내용 확인")');
  await page.click('button:has-text("패스키로 서명하고 등록")');
  await page.waitForURL((to) => to.pathname !== '/pay/mandate', { timeout: 4000 }).catch(() => {});
  await page.goto(url('/account/payment-methods'));
  const renewed = await permitIs('2,000,000원');
  ok(
    '폐기한 뒤에는 결제 권한을 다시 등록할 수 있다',
    renewed !== '' && !renewed.includes('미등록'),
    renewed,
  );

  // 패스키를 모두 잃었을 때: 요청 → 72시간 기다림 → 끝내기. 키보드로만 한다
  await page.goto(url('/account/passkeys'));
  const panel = page.locator('section[aria-labelledby="pk-reset-h"]');
  const press = async (name) => {
    await panel.getByRole('button', { name, exact: true }).focus();
    await page.keyboard.press('Enter');
  };
  const agree = async () => {
    await panel.getByRole('checkbox').focus();
    await page.keyboard.press('Space');
  };
  const says = (text) =>
    panel
      .getByText(text)
      .waitFor({ timeout: 4000 })
      .then(() => true)
      .catch(() => false);
  await panel.getByRole('button').first().waitFor({ timeout: 4000 });
  await press('패스키를 모두 잃어버렸나요?');
  await page.setViewportSize({ width: 360, height: 800 });
  const tight = await spills(page);
  ok('패스키 초기화: 360px 폭에서 넘치지 않는다', tight.length === 0, tight.join(' | '));
  await page.setViewportSize(D.viewport);
  const warned = await panel.textContent();
  const mustAgree = await panel.getByRole('button', { name: '초기화 요청' }).isDisabled();
  await agree();
  await press('초기화 요청');
  ok(
    '패스키 초기화: 72시간과 사라지는 것을 알리고, 확인해야 요청할 수 있다',
    ['72시간', '패스키와 카드가 모두 지워지고 결제 권한이 폐기'].every((t) => warned.includes(t)) &&
      mustAgree &&
      (await says('부터 초기화할 수 있습니다')),
    warned,
  );
  ok(
    '패스키 초기화: 기다리는 동안에는 끝낼 수 없고 요청을 취소할 수 있다',
    (await panel.getByRole('button', { name: '패스키 초기화' }).count()) === 0 &&
      (await panel.getByRole('button', { name: '요청 취소' }).count()) === 1,
  );
  await press('요청 취소');
  const undone = await says('초기화 요청을 취소했습니다.');
  await press('패스키를 모두 잃어버렸나요?');
  await agree();
  await press('초기화 요청');
  await says('부터 초기화할 수 있습니다');
  backend.endResetWait();
  await page.reload();
  const canEnd = await says('지금 초기화할 수 있습니다');
  await agree();
  await press('패스키 초기화');
  const wiped = await page
    .waitForSelector('[role="status"]:has-text("패스키를 초기화했습니다")', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  const focused = await page.evaluate(() => document.activeElement?.textContent);
  // 카드는 초기화하면서 이미 지워졌다. 새로 등록하면 지워진다고 또 알리지 않는다
  const oldCards = await page.locator('text=예전에 등록한 카드가 있으면').count();
  ok(
    '패스키 초기화: 취소하고 다시 요청한 뒤, 때가 되면 끝내고 첫 패스키 등록으로 잇는다',
    undone &&
      canEnd &&
      wiped !== '' &&
      focused === '패스키 등록' &&
      oldCards === 0 &&
      (await panel.count()) === 0,
    JSON.stringify({ undone, canEnd, wiped, focused, oldCards }),
  );
  await page.goto(url('/account/payment-methods'));
  const noPermit = await permitIs('미등록');
  const noCard = await page
    .waitForSelector('main:not(:has-text("4821"))', { timeout: 4000 })
    .then(() => true)
    .catch(() => false);
  ok('패스키 초기화: 끝내면 카드와 결제 권한도 없다', noPermit !== '' && noCard, noPermit);
  await ctx.close();
}

/* 6) Google 로그인 연동: 로그인이 필요한 화면 · 거절 · 이미 가입한 계정 · 토큰 재발급 · 로그아웃 */
if (only !== 'auto') {
  const { ctx, page } = await open(D);
  const stored = async () =>
    JSON.parse((await page.evaluate(() => localStorage.getItem('tp.auth'))) || 'null');
  // 가짜 백엔드가 n 개의 요청을 더 받을 때까지 (최대 3초) 기다린다
  const settle = async (from, n) => {
    for (let i = 0; i < 30 && backend.calls.length < from + n; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(150);
    return backend.calls.slice(from);
  };

  await page.goto(url('/signup'));
  await page.waitForURL('**/login', { timeout: 4000 }).catch(() => {});
  ok('로그인하지 않고 회원 정보 입력을 열면 로그인 화면으로 간다', at(page, '/login'));

  await page.waitForSelector('.auth-gsi .fake-gsi', { timeout: 4000 }).catch(() => {});
  await page.evaluate(() => {
    window.__googleAccount = 'unverified';
  });
  await page.click('.auth-gsi .fake-gsi');
  const refused = await page
    .waitForSelector('.auth-go [role="alert"]', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '백엔드가 거절하면(이메일 미인증) 이유를 보여 주고 로그인 화면에 남는다',
    at(page, '/login') && /이메일 인증/.test(refused) && (await stored()) === null,
    refused,
  );

  await page.evaluate(() => {
    window.__googleAccount = 'traveler';
  });
  await go(page, '**/search', () => page.click('.auth-gsi .fake-gsi'), '.ask');
  ok(
    '이미 가입한 계정은 회원 정보 입력을 건너뛰고, 적어 둔 문장이 없으니 새 검색으로 간다',
    at(page, '/search'),
  );
  await page.waitForSelector('.hdr .me', { timeout: 4000 }).catch(() => {});
  const me = await page.evaluate(() => document.querySelector('.hdr .me')?.textContent ?? '');
  ok('상단 바에 로그인한 사람의 이름이 보인다', me.includes('여행자님'), me);

  await page.goto(url('/login'));
  await page.waitForURL('**/search', { timeout: 4000 }).catch(() => {});
  ok('이미 로그인한 채로 로그인 화면을 열면 바로 다음 화면으로 간다', at(page, '/search'));

  await page.goto(url('/'));
  await page.waitForSelector('.lp-top a', { timeout: 4000 }).catch(() => {});
  const top = await page.evaluate(() =>
    [...document.querySelectorAll('.lp-top a')].map((a) => a.textContent.trim()).join(' | '),
  );
  ok('로그인한 채로 랜딩에 오면 [로그인] 대신 [새 검색]이 보인다', top.startsWith('새 검색'), top);

  // 30분이 지나 access token 이 만료된 뒤 다시 열면: 401 → refresh token 으로 새 쌍 → 다시 묻는다
  await page.goto(url('/search'));
  await page.waitForSelector('.hdr .me', { timeout: 4000 }).catch(() => {});
  await settle(backend.calls.length, 1);
  const before = await stored();
  backend.expireAccessTokens();
  const mark = backend.calls.length;
  await page.reload();
  // 새 검색 화면은 회원 정보 · 내 결제 권한 · 내 자동 결제 · 최근 검색 · 읽지 않은 알림 수를 함께 묻는다. 모두 401 을 받아도 재발급은 한 번이고, 다섯 요청을 다시 보낸다
  const seq = await settle(mark, 11);
  const after = await stored();
  const cut = seq.indexOf('POST /auth/refresh');
  const asked = (list) => [...list].sort().join(', ');
  const all =
    'GET /auto-payments/me (토큰), GET /mandates/me (토큰), GET /notifications/unread-count (토큰), GET /searches (토큰), GET /users/me (토큰)';
  ok(
    'access token 이 만료되면 refresh token 으로 새 쌍을 받아 같은 요청을 다시 보낸다',
    seq.filter((c) => c === 'POST /auth/refresh').length === 1 &&
      asked(seq.slice(0, cut)) === all &&
      asked(seq.slice(cut + 1)) === all &&
      after?.refreshToken !== before.refreshToken &&
      backend.isRevoked(before.refreshToken),
    seq.join(' → '),
  );

  await page.click('.hdr .me');
  const menu = await page
    .waitForSelector('.me-menu', { timeout: 2000 })
    .then((el) => el.textContent())
    .catch(() => '');
  await go(
    page,
    (u) => u.pathname === '/',
    () => page.click('.me-menu .me-it:has-text("로그아웃")'),
    '.lp-top',
  );
  await settle(backend.calls.length, 1);
  ok(
    '계정 메뉴의 로그아웃: refresh token 을 폐기하고 이 기기의 로그인을 지운 뒤 랜딩으로 간다',
    menu.includes('traveler@example.com') &&
      at(page, '/') &&
      backend.isRevoked(after.refreshToken) &&
      (await stored()) === null,
    menu,
  );

  // 다른 기기에서 폐기돼 refresh token 도 쓸 수 없으면: 로그인이 풀린다
  await page.goto(url('/login'));
  await page.waitForSelector('.auth-gsi .fake-gsi', { timeout: 4000 }).catch(() => {});
  await go(page, '**/search', () => page.click('.auth-gsi .fake-gsi'), '.ask');
  backend.expireAccessTokens();
  backend.revokeAll();
  await page.reload();
  await page.waitForSelector('.hdr a[href="/login"]', { timeout: 4000 }).catch(() => {});
  ok(
    'refresh token 까지 쓸 수 없으면 로그인이 풀리고 상단 바에 [로그인]이 보인다',
    (await stored()) === null &&
      (await page.evaluate(() => !!document.querySelector('.hdr a[href="/login"]'))),
  );
  await ctx.close();
}

/* 6-1) 같은 탭을 다음 사람이 이어서 쓴다: 앞 사람이 적은 검색 문장이 보이거나 검색에 쓰이지 않는다 */
if (only !== 'auto') {
  const { ctx, page } = await open(D);
  backend.addMember('other');
  const written = ['부산에서 오사카, 성인 2명', '난바역 근처 호텔 2박', '먹거리 위주'];
  const asks = () => page.$$eval('.ask input', (list) => list.map((input) => input.value));
  const empty = (values) => values.length === 3 && values.every((v) => v === '');
  const write = async () => {
    for (const [i, text] of written.entries()) await page.locator('.ask input').nth(i).fill(text);
  };
  const signIn = async (account) => {
    await page.waitForSelector('.auth-gsi .fake-gsi', { timeout: 4000 }).catch(() => {});
    await page.evaluate((name) => (window.__googleAccount = name), account);
    await go(page, '**/search', () => page.click('.auth-gsi .fake-gsi'), '.ask');
  };

  await page.goto(url('/login'));
  await signIn('traveler');
  await write();
  const mine = await asks();
  await page.click('.hdr .me');
  await go(
    page,
    (u) => u.pathname === '/',
    () => page.click('.me-menu .me-it:has-text("로그아웃")'),
    '.ask',
  );
  await page.waitForSelector('.lp-top a[href="/login"]', { timeout: 4000 }).catch(() => {});
  const afterOut = await asks();
  await page.goto(url('/login'));
  await signIn('other');
  await page.waitForSelector('.hdr .me', { timeout: 4000 }).catch(() => {});
  const next = await asks();
  const who = await page.evaluate(() => document.querySelector('.hdr .me')?.textContent ?? '');
  ok(
    'A 로그아웃 → B 로그인: 랜딩과 새 검색의 입력 칸이 비어 있다',
    mine.join() === written.join() && empty(afterOut) && who.includes('다음 사람') && empty(next),
    [...afterOut, ...next].join(' | '),
  );

  // 로그인이 만료되면 적은 문장을 남긴다. 다른 사람이 로그인하면 그 문장으로 검색을 시작하지 않는다
  await write();
  backend.expireAccessTokens();
  backend.revokeAll();
  await go(
    page,
    '**/login?from=search',
    () => page.locator('.ask input').nth(2).press('Enter'),
    '.rc',
  );
  const kept = await page.evaluate(() => document.querySelector('.rc')?.textContent ?? '');
  const mark = backend.calls.length;
  await signIn('traveler');
  await page.waitForSelector('.hdr .me', { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(500);
  ok(
    '만료 뒤 다른 사람이 로그인: 남아 있던 문장을 지우고, 그 문장으로 검색을 시작하지 않는다',
    kept.includes(written[0]) &&
      at(page, '/search') &&
      empty(await asks()) &&
      !backend.calls.slice(mark).some((c) => c.startsWith('POST /searches')),
    backend.calls.slice(mark).join(' → '),
  );
  await ctx.close();
}

/* 6-2) 마지막 패스키를 지우고 새로 등록하면 예전 카드가 없어진다. 새로고침하지 않고 카드 화면으로 돌아와도 남아 보이지 않는다 */
if (only !== 'auto') {
  const { ctx, page } = await open(D);
  // 계정 메뉴로만 화면을 옮긴다: 새로고침하면 받아 둔 카드 목록이 사라져 결함이 드러나지 않는다.
  // 주소가 먼저 바뀌고 잠깐은 앞 화면이 남아 있으므로, 가려는 화면에만 있는 제목의 패널을 기다린다
  const menuTo = (name, path, title) => async () => {
    await page.click('.hdr .me');
    await go(
      page,
      (u) => u.pathname === path,
      () => page.click(`.me-menu .me-it:has-text("${name}")`),
      `.pnl:has-text("${title}"):has(.doc), .pnl:has-text("${title}가 없습니다")`,
    );
  };
  const toCards = menuTo('결제수단', '/account/payment-methods', '등록된 카드');
  const toPasskeys = menuTo('패스키', '/account/passkeys', '등록된 패스키');
  const textOf = (selector) =>
    page
      .waitForSelector(selector, { timeout: 4000 })
      .then((el) => el.textContent())
      .catch(() => '');
  const rows = () => page.locator('.pnl:has-text("등록된 패스키") .doc').count();
  // 안내는 버튼의 설명으로 이어 두어 화면을 읽어 주는 프로그램도 함께 읽는다
  const described = (label) =>
    page.evaluate((text) => {
      const button = [...document.querySelectorAll('.pnl button')].find((b) =>
        b.textContent.includes(text),
      );
      return document.getElementById(button?.getAttribute('aria-describedby') ?? '')?.textContent;
    }, label);
  const LAST = '마지막 패스키입니다. 지운 뒤 패스키를 새로 등록하면';
  const OLD = '예전에 등록한 카드가 있으면, 패스키를 새로 등록할 때 카드가 삭제되고';
  const CARD = '목업카드 ···· 4821';

  await page.goto(url('/login'));
  await page.waitForSelector('.auth-gsi .fake-gsi', { timeout: 4000 }).catch(() => {});
  await page.evaluate(() => (window.__googleAccount = 'other'));
  await go(page, '**/search', () => page.click('.auth-gsi .fake-gsi'), '.ask');
  await page.goto(url('/pay/mandate'));
  await page.waitForSelector('.su-form', { timeout: 4000 }).catch(() => {});
  await page.evaluate(fakePasskey, 0);
  await page.click('button:has-text("서명할 내용 확인")');
  await go(
    page,
    (u) => u.pathname !== '/pay/mandate',
    () => page.click('button:has-text("패스키로 서명하고 등록")'),
  );
  await toCards();
  const cardsBefore = await textOf('.pnl:has-text("등록된 카드"):has(.doc)');
  const mandateBefore = await textOf('[aria-label="결제 권한"]:has-text("등록됨")');

  await toPasskeys();
  await page.click('button:has-text("패스키 추가")');
  await page.click('button:has-text("새 패스키 만들기")', { timeout: 4000 });
  await page.waitForSelector('text=2 / 10개', { timeout: 4000 }).catch(() => {});
  const added = await rows();
  await page.locator('.doc button:has-text("삭제")').first().click();
  const twoLeft = await page.locator(`text=${LAST}`).count();
  await page.click('button:has-text("삭제 확인")');
  await page.waitForSelector('text=1 / 10개', { timeout: 4000 }).catch(() => {});
  await toCards();
  const cardsKept = await textOf('.pnl:has-text("등록된 카드"):has(.doc)');
  ok(
    '패스키가 이미 있을 때 더하고 하나를 지우면 카드는 그대로이고, 마지막 패스키 안내는 나오지 않는다',
    cardsBefore.includes(CARD) &&
      mandateBefore.includes('등록됨') &&
      added === 2 &&
      twoLeft === 0 &&
      cardsKept.includes(CARD),
    `${added}개 · 안내 ${twoLeft}`,
  );

  // 하나 남았다. 키보드로 지운다
  await toPasskeys();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.focus('.doc button:has-text("삭제")');
  await page.keyboard.press('Enter');
  const warned = await textOf('.pnl:has(button:has-text("삭제 확인")) .note');
  const tightRow = await spills(page);
  ok(
    '마지막 패스키를 지우기 전에 카드와 결제 권한이 어떻게 되는지 알린다 (360px 폭에서 넘치지 않는다)',
    (await rows()) === 1 &&
      warned.includes(LAST) &&
      (await described('삭제 확인'))?.startsWith(LAST) &&
      tightRow.length === 0,
    `${warned} ${tightRow.join(' | ')}`,
  );
  await page.focus('button:has-text("삭제 확인")');
  await page.keyboard.press('Enter');
  // 지울 때의 안내를 보지 못한 회원도 있으므로, 새로 등록하기 전에도 알린다
  const noticed = await textOf('.pnl:has(button:has-text("패스키 등록")) .note');
  const tightEmpty = await spills(page);
  ok(
    '패스키가 없으면 새로 등록하기 전에 예전 카드와 결제 권한이 어떻게 되는지 알린다 (360px 폭에서 넘치지 않는다)',
    noticed.includes(OLD) &&
      (await described('패스키 등록'))?.startsWith(OLD) &&
      tightEmpty.length === 0,
    `${noticed} ${tightEmpty.join(' | ')}`,
  );
  await page.setViewportSize(D.viewport);
  await toCards();
  const cardsLeft = await textOf('.pnl:has-text("등록된 카드"):has(.doc)');
  await toPasskeys();
  await page.focus('button:has-text("패스키 등록")');
  await page.keyboard.press('Enter');
  await page.waitForSelector('text=1 / 10개', { timeout: 4000 }).catch(() => {});
  const registered = await textOf('[role="status"]:has-text("패스키를 등록했습니다")');
  // 카드 화면에 그려지는 것을 모두 적어 둔다: 잠깐이라도 지워진 카드가 보이면 잡는다
  await page.evaluate((card) => {
    window.__sawCard = false;
    new MutationObserver(() => {
      if (document.querySelector('main')?.textContent.includes(card)) window.__sawCard = true;
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  }, CARD);
  await toCards();
  const cardsAfter = await textOf(
    '.pnl:has-text("등록된 카드"):has-text("등록된 카드가 없습니다")',
  );
  const mandateAfter = await textOf('[aria-label="결제 권한"]:has-text("미등록")');
  const saw = await page.evaluate(() => window.__sawCard);
  ok(
    '새 첫 패스키를 등록하고 새로고침 없이 카드 화면으로 돌아오면, 지워진 카드와 폐기된 결제 권한이 보이지 않는다',
    cardsLeft.includes(CARD) &&
      registered.includes('패스키를 등록했습니다') &&
      cardsAfter.includes('0장') &&
      mandateAfter.includes('미등록') &&
      !saw,
    `지운 뒤 "${cardsLeft.slice(0, 60)}" · 등록 뒤 "${cardsAfter.slice(0, 60)}" · 잠깐 보임 ${saw}`,
  );
  await ctx.close();
}

/* 7) 자동 결제: 서버가 연 회원에게만 보인다. 1)~6) 은 모두 닫힌 서버로 한다 */
if (only !== 'main')
  await autoPaymentFlow({ open, url, ok, go, at, spills, desktop: D, deployed: !arg('base') });

console.log(errs.length ? errs.join('\n') : '페이지 오류 없음');
await browser.close();
await server.stop();
if (failed || errs.length) {
  console.log(`실패 ${failed}건`);
  process.exit(1);
}
console.log('모두 통과');
