// 자동 결제 흐름 검사 (scripts/flow-test.mjs 가 부른다). 서버가 자동 결제를 연 회원으로, 가입 기록이 따로인 가짜 백엔드를 쓴다.
import { createFakeBackend } from './fake-backend.mjs';

// 주소가 IP(127.0.0.1)라 진짜 패스키 창은 뜨지 않는다. 서명한 것처럼 답한다. 새로고침하면 사라지므로 다시 단다
const signLikePasskey = () => {
  const bytes = new Uint8Array([1, 2, 3]).buffer;
  navigator.credentials.get = () =>
    Promise.resolve({
      id: 'flow',
      rawId: bytes,
      type: 'public-key',
      response: { clientDataJSON: bytes, authenticatorData: bytes, signature: bytes },
      getClientExtensionResults: () => ({}),
    });
};

/** deployed: 배포 머리글(vercel.json)을 붙여 띄운 서버인가 */
export async function autoPaymentFlow({ open, url, ok, go, at, spills, desktop, deployed }) {
  const backend = createFakeBackend();
  backend.addMember('traveler');
  // hasTouch: 마우스로도 손가락(page.tap)으로도 눌러 본다
  const { ctx, page } = await open({ ...desktop, hasTouch: true }, backend);
  // 세 화면이 함께 쓰는 문장이다. 실제 결제로 바꿀 때 화면의 안내와 함께 지운다
  const TEST_PAYMENT =
    '지금은 테스트 결제입니다. 카드에서 돈이 빠지지 않고 실제로 예약되지 않습니다.';
  const text = (selector) =>
    page
      .waitForSelector(selector, { timeout: 4000 })
      .then((el) => el.textContent())
      .catch(() => '');

  await page.goto(url('/login'));
  await page.waitForSelector('.auth-gsi .fake-gsi', { timeout: 4000 }).catch(() => {});
  await go(page, '**/search', () => page.click('.auth-gsi .fake-gsi'), '.ask');

  // 결제 권한: 닫힌 서버에서는 고를 것이 두 가지다
  const AUTO = /3~7분 뒤 자동 결제/;
  const modes = page.getByRole('group', { name: '결제 승인 방식' });
  await page.goto(url('/pay/mandate'));
  await page.waitForSelector('.su-form', { timeout: 4000 }).catch(() => {});
  const closed = await modes.getByRole('radio').count();
  backend.openAutoPayment();
  await page.reload();
  await modes.getByRole('radio', { name: AUTO }).waitFor({ timeout: 4000, state: 'attached' });
  ok(
    '자동 결제 승인 방식: 서버가 열었을 때만 보이고, 기본 선택은 그대로 패스키다',
    closed === 2 &&
      (await modes.getByRole('radio').count()) === 3 &&
      (await modes.getByRole('radio', { name: '매 결제마다 패스키' }).isChecked()),
    `${closed}개`,
  );
  // 키보드로 고른다: 라디오 묶음에서 아래 화살표 두 번
  await modes.getByRole('radio', { name: '매 결제마다 패스키' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const warned = await text('.fld:has(input[name="approve"]) .note');
  ok(
    '자동 결제 승인 방식: 버튼을 누르지 않아도 결제된다는 것과 멈출 수 있는 것을 알린다',
    ['버튼을 누르지 않아도 등록한 카드로 결제됩니다', '켠 경우에만', '멈출 수', '패스키'].every(
      (t) => warned.includes(t),
    ),
    warned,
  );
  const tested = await text('.fld:has(input[name="approve"])');
  ok('자동 결제 승인 방식: 테스트 결제라고 알린다', tested.includes(TEST_PAYMENT), tested);
  await page.setViewportSize({ width: 360, height: 800 });
  const wide = await spills(page);
  ok('자동 결제 승인 방식: 360px 폭에서 넘치지 않는다', wide.length === 0, wide.join(' | '));
  await page.setViewportSize(desktop.viewport);

  const review = 'button:has-text("서명할 내용 확인")';
  await page.click('label.opt:has-text("숙소")');
  await page.click(review);
  const refused = await text('.fld .hint.bad');
  const asked = () => backend.calls.filter((c) => c.includes('/mandates/signing-options')).length;
  ok(
    '자동 결제 승인 방식: 숙소를 허용하지 않으면 서명하기 전에 막는다',
    refused.includes('항공권과 숙소를 모두 허용') && asked() === 0,
    refused,
  );
  await page.click('label.opt:has-text("숙소")');
  await page.click(review);
  const doc = await text('.two-r:has-text("권한 증명서"):has(button)');
  await page.evaluate(signLikePasskey);
  await go(page, '**/search', () => page.click('button:has-text("패스키로 서명하고 등록")'));
  await page.goto(url('/account/payment-methods'));
  const saved = await text('section[aria-label="결제 권한"]:has-text("승인 방식")');
  ok(
    '자동 결제 승인 방식: 서명하고 등록하면 결제수단 관리에 그 승인 방식이 보인다',
    AUTO.test(doc) && AUTO.test(saved) && at(page, '/account/payment-methods'),
    saved,
  );

  // 새 검색의 스위치: 늘 꺼진 채로 시작하고, 켜면 여행자 · 동의 · 카드와 한도를 보여 준다
  const SIGN = '.mdl button:has-text("서명하고 검색")';
  /** 켠 채로 시작하면 뜨는 창에서 패스키로 서명한다 */
  const sign = async () => {
    await page.evaluate(signLikePasskey);
    await page.click(SIGN, { timeout: 4000 });
  };
  const started = () => backend.calls.filter((c) => c.startsWith('POST /searches ')).length;
  const toggle = page.getByRole('switch', { name: 'AI 자동 결제' });
  await page.goto(url('/search'));
  await toggle.waitFor({ timeout: 4000, state: 'attached' });
  const off = !(await toggle.isChecked());
  for (const [i, t] of ['1월 9일 부산에서 오사카, 성인 2명', '난바역 근처', '미술관'].entries()) {
    await page.locator('.ask input').nth(i).fill(t);
  }
  await toggle.focus();
  await page.keyboard.press('Space');
  const panel = await text('.home-ap:has(ul)');
  ok(
    '자동 결제 스위치: 꺼진 채로 시작하고, 키보드로 켜면 여행자 · 동의 · 카드와 한도가 나온다',
    off &&
      (await toggle.isChecked()) &&
      ['문장에 적은 인원만큼 골라 주세요', '동의합니다', '목업카드 ···· 4821', '1회'].every((t) =>
        panel.includes(t),
      ) &&
      (await text('.home-f ~ .home-p')).includes('3분 뒤'),
    panel,
  );
  ok('자동 결제 스위치: 켜면 테스트 결제라고 알린다', panel.includes(TEST_PAYMENT), panel);
  await page.setViewportSize({ width: 360, height: 800 });
  const wideSwitch = await spills(page);
  ok(
    '자동 결제 스위치: 360px 폭에서 넘치지 않는다',
    wideSwitch.length === 0,
    wideSwitch.join(' | '),
  );
  await page.setViewportSize(desktop.viewport);

  const last = page.locator('.ask input').nth(2);
  await last.press('Enter');
  const held = await text('.home-m[role="alert"]');
  ok(
    '자동 결제 스위치: 동의하지 않으면 시작하지 않고 까닭을 알린다. 끄지도 않는다',
    held.includes('동의해 주세요') && started() === 0 && (await toggle.isChecked()),
    held,
  );
  await page.click('.home-ap button:has-text("고르기")');
  await page.click('.mdl li:has-text("KIM MINSU") .chk', { timeout: 4000 });
  await page.click('.mdl button:has-text("완료")');
  await page.locator('.home-ap .chk:has-text("동의합니다")').click();
  await page.selectOption('#auto-pay-wait', '5분');
  await last.press('Enter');
  const terms = await text('.mdl:has-text("서명할 내용")');
  ok(
    '자동 결제 서명: 검색하기 전에 서버가 확정한 문장 · 여행자 · 최대 금액 · 대기 시간을 보여 준다',
    ['1월 9일 부산에서 오사카, 성인 2명', 'KIM MINSU', '최대 금액', '5분'].every((t) =>
      terms.includes(t),
    ) && started() === 0,
    terms,
  );
  await page.setViewportSize({ width: 360, height: 800 });
  const wideTerms = await spills(page);
  ok('자동 결제 서명: 360px 폭에서 넘치지 않는다', wideTerms.length === 0, wideTerms.join(' | '));
  await page.setViewportSize(desktop.viewport);
  await page.click('.mdl button:has-text("고치기")');
  ok(
    '자동 결제 서명: [고치기]를 누르면 검색하지 않고 켠 채로 돌아간다',
    started() === 0 && (await toggle.isChecked()) && !(await page.isVisible('.mdl')),
  );
  await last.press('Enter');
  await page.waitForSelector(SIGN, { timeout: 4000 });
  backend.skip(300_000);
  await sign();
  const late = await text('main [role="alert"]:has-text("서명할 수 있는 시간이 지났")');
  ok(
    '자동 결제 서명: 5분이 지난 서명은 거절되고, 검색하지 않은 채 다시 하라고 알린다',
    late.includes('다시') && started() === 1 && at(page, '/search') && (await toggle.isChecked()),
    late,
  );
  await last.press('Enter');
  await go(page, '**/search/progress?**', sign, '.srch-ap');
  const running = await text('.srch-ap');
  ok(
    '자동 결제 스위치: 켜고 시작하면 검색 중 화면에 "자동 결제 켜짐"이 보인다',
    started() === 2 && running.includes('자동 결제 켜짐') && running.includes('멈추기'),
    running,
  );
  await page.setViewportSize({ width: 360, height: 800 });
  const wideRunning = await spills(page);
  ok(
    '검색 중 자동 결제: 360px 폭에서 넘치지 않는다',
    wideRunning.length === 0,
    wideRunning.join(' | '),
  );
  await page.setViewportSize(desktop.viewport);
  await page.click('.srch-ap button');
  const stopped = await text('.srch-ap:not(:has(button))');
  ok(
    '검색 중 자동 결제: [멈추기]를 누르면 멈췄다고 알리고 검색은 계속된다',
    stopped.includes('자동 결제를 멈췄습니다. 검색은 계속됩니다.') &&
      backend.calls.some((c) => c.startsWith('POST /auto-payments/1/cancel')) &&
      !backend.calls.some((c) => c.startsWith('POST /searches/1/versions/1/cancel')) &&
      at(page, '/search/progress?searchId=1&versionNo=1'),
    stopped,
  );
  await page.waitForURL('**/results?**', { timeout: 15_000 }).catch(() => {});
  ok(
    '검색 중 자동 결제: 멈춘 뒤에도 검색이 끝나면 결과 화면으로 간다',
    at(page, '/results?searchId=1&versionNo=1'),
    page.url(),
  );
  await page.goto(url('/search'));
  await toggle.waitFor({ timeout: 4000, state: 'attached' });
  ok(
    '자동 결제 스위치: 한 번 켜고 검색했어도 다음 검색에서는 다시 꺼져 있다',
    !(await toggle.isChecked()),
  );

  // 남은 시간 화면과 결과 화면의 상태. 서버의 시각은 skip 으로 앞당기고, 화면은 탭이 다시 보일 때처럼 바로 다시 읽게 한다
  const RESULT = '.ap-line';
  const reread = () => page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  const phone = async (name) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const wide = await spills(page);
    ok(`${name}: 360px 폭에서 넘치지 않는다`, wide.length === 0, wide.join(' | '));
    await page.setViewportSize(desktop.viewport);
  };
  /** 자동 결제를 켜고 검색해 결과 화면까지 간다 */
  const searchOn = async () => {
    await page.goto(url('/search'));
    await toggle.waitFor({ timeout: 4000, state: 'attached' });
    await toggle.focus();
    await page.keyboard.press('Space');
    await page.click('.home-ap button:has-text("고르기")');
    await page.click('.mdl li:has-text("KIM MINSU") .chk', { timeout: 4000 });
    await page.click('.mdl button:has-text("완료")');
    await page.locator('.home-ap .chk:has-text("동의합니다")').click();
    await last.press('Enter');
    await go(page, '**/search/progress?**', sign, '.srch-ap');
    await go(page, '**/results?**', () => backend.skip(20_000), RESULT);
  };
  const paid = () => backend.calls.filter((c) => /^(POST|PUT) \/checkouts/.test(c));

  await searchOn();
  const arrived = await text(RESULT);
  await page.keyboard.press('Shift');
  const stayed = await text(RESULT);
  ok(
    '결과 화면의 자동 결제: 검색 중 화면에서 넘어오면 곧 넘어간다고 알리고, 키를 누르면 그만둔다',
    arrived.includes('초 뒤 남은 시간 화면으로 넘어갑니다') &&
      !stayed.includes('넘어갑니다') &&
      stayed.includes('남은 시간 보기'),
    `${arrived} → ${stayed}`,
  );
  await phone('결과 화면의 자동 결제');

  // 누르는 동안 문장이 사라지면 버튼과 그 아래가 올라와 click 이 다른 곳으로 간다. 폭이 좁으면 문장이 네 줄이라 많이 올라온다.
  // 터치는 손을 뗀 뒤 그 자리에 있는 것을 다시 찾아 click 을 보내므로 마우스와 따로 본다
  const SOON = `${RESULT}:has-text("초 뒤 남은 시간 화면으로 넘어갑니다")`;
  /** 문장이 보이는 동안 한 번만 눌러 그 화면에 있는지 본다. 10초 뒤에 저절로 넘어간 것을 세지 않게 짧게 기다린다 */
  const firstPress = async (viewport, press, selector, path) => {
    await page.setViewportSize(viewport);
    // 끝난 검색의 검색 중 화면을 열면 막 끝난 것처럼 결과 화면으로 넘어온다
    const again = () => page.goto(url('/search/progress?searchId=2&versionNo=1'));
    await go(page, '**/results?**', again, SOON);
    const soon = await page.isVisible(SOON);
    await page[press](selector, { timeout: 4000 }).catch(() => {});
    await page.waitForURL(url(path), { timeout: 3000 }).catch(() => {});
    return soon && at(page, path);
  };
  const narrow = { width: 390, height: 844 };
  const COUNTING = '/pay/auto?searchId=2&versionNo=1';
  const REWRITE = 'a:has-text("문장 다시 적기")';
  for (const [name, ...pressed] of [
    ['390px 폭의 버튼, 마우스', narrow, 'click', `${RESULT} a`, COUNTING],
    ['390px 폭의 버튼, 터치', narrow, 'tap', `${RESULT} a`, COUNTING],
    ['넓은 폭의 줄 아래 링크, 마우스', desktop.viewport, 'click', REWRITE, '/search'],
  ])
    ok(
      `결과 화면의 자동 결제: 넘어간다는 문장이 보이는 동안 첫 번째로 눌러도 그 화면으로 간다 (${name})`,
      await firstPress(...pressed),
      page.url(),
    );
  const remains = await firstPress(narrow, 'tap', 'h1', '/results?searchId=2&versionNo=1');
  const alone = await text(`${RESULT}:not(:has-text("넘어갑니다"))`);
  ok(
    '결과 화면의 자동 결제: 화면의 다른 곳을 누르면 넘기지 않고 버튼만 남긴다',
    remains && alone.includes('남은 시간 보기'),
    alone,
  );
  await page.setViewportSize(desktop.viewport);
  backend.skip(4000);
  await go(page, '**/pay/auto?searchId=2&versionNo=1', () => page.click(`${RESULT} a`), '.ap-left');
  const counting = await text('main');
  ok(
    '남은 시간: 조합 · 확정 금액 · 카드 · 남은 시간을 보여 준다',
    [
      '결제까지 남은 시간',
      '결제할 조합',
      '확정 금액',
      '서명한 최대 금액',
      '목업카드 ···· 4821',
      '자동 결제 멈추기',
    ].every((t) => counting.includes(t)) && /[23]분 \d\d초/.test(await text('.ap-left')),
    counting,
  );
  ok('남은 시간: 테스트 결제라고 알린다', counting.includes(TEST_PAYMENT), counting);
  await phone('남은 시간');
  await page.reload();
  await page.waitForSelector('.ap-left', { timeout: 4000 }).catch(() => {});
  const cancel = page.getByRole('button', { name: '자동 결제 멈추기' });
  await cancel.focus();
  await page.keyboard.press('Enter');
  const halted = await text('section[aria-label="자동 결제 결과"]');
  ok(
    '남은 시간: 새로고침해도 이어지고, 키보드로 멈추면 되묻지 않고 멈췄다고 알린다',
    halted.includes('카드에서 돈이 빠지지 않았습니다') &&
      halted.includes('직접 결제') &&
      (await text('h1')) === '자동 결제를 멈췄습니다' &&
      backend.calls.some((c) => c.startsWith('POST /auto-payments/2/cancel')) &&
      at(page, '/pay/auto?searchId=2&versionNo=1'),
    halted,
  );
  await phone('자동 결제 결과');

  // 기다리는 동안 다른 조합을 고르거나 직접 결제하면 서버가 멈춘다. 하기 전에 묻는다
  const ASK = 'dialog:has-text("자동 결제를 멈추고")';
  const changes = () => backend.calls.filter((c) => /^PUT .*\/combination/.test(c)).length;
  await searchOn();
  backend.skip(4000);
  await reread();
  await page.waitForSelector(`${RESULT} [role="timer"]`, { timeout: 4000 }).catch(() => {});
  const row = page.locator('article.fo').first();
  const stays = row.locator('input[name^="stay-"]');
  const picked = () => stays.evaluateAll((all) => all.findIndex((r) => r.checked));
  const first = await picked();
  await row.locator('summary').focus();
  await page.keyboard.press('Enter');
  await stays.nth(first).focus();
  await page.keyboard.press('ArrowDown');
  const question = await text(ASK);
  await phone('멈추기 전에 묻기');
  await page.keyboard.press('Escape');
  await page.waitForSelector(ASK, { state: 'detached', timeout: 4000 }).catch(() => {});
  ok(
    '조합 바꾸기: 자동 결제가 기다리면 먼저 묻고, Esc 로 닫으면 보내지 않고 고른 것도 그대로다',
    question.includes('조합을 바꾸면 기다리고 있는 자동 결제가 멈춥니다') &&
      changes() === 0 &&
      (await picked()) === first &&
      (await text(RESULT)).includes('남은 시간 보기'),
    question,
  );
  await stays.nth(first).focus();
  await page.keyboard.press('ArrowDown');
  await page.getByRole('button', { name: '멈추고 조합 바꾸기' }).focus();
  await page.keyboard.press('Enter');
  await page
    .waitForFunction(() => document.querySelector('.ap-line')?.textContent.includes('멈췄습니다'), {
      timeout: 4000,
    })
    .catch(() => {});
  const swapped = await text(RESULT);
  ok(
    '조합 바꾸기: 확인하면 한 번만 보내고, 자동 결제의 상태를 다시 읽어 멈췄다고 알린다',
    changes() === 1 && (await picked()) !== first && swapped.includes('자동 결제를 멈췄습니다'),
    `${changes()}번, ${swapped}`,
  );

  await searchOn();
  backend.skip(4000);
  await page.goto(url('/pay/checkout?searchId=3&versionNo=1'));
  const notice = await text('.note:has-text("자동 결제")');
  await phone('결제 확인의 자동 결제 알림');
  await page.click('.pnl:has-text("탑승객 · 투숙객") button:has-text("고르기")', { timeout: 4000 });
  await page.click('.mdl li:has-text("KIM MINSU") .chk', { timeout: 4000 });
  await page.click('.mdl button:has-text("완료")');
  for (const box of await page.locator('.two-m .chk').all()) await box.click();
  await page.click('button:has-text("결제 금액 확인")', { timeout: 4000 });
  const warning = await text(ASK);
  const early = paid().length;
  await page.click('button:has-text("멈추고 금액 확인")', { timeout: 4000 });
  await page.waitForSelector('button:has-text("승인하고 결제")', { timeout: 6000 }).catch(() => {});
  ok(
    '직접 결제: 다른 검색의 자동 결제가 기다리면 위쪽에 알리고, 금액을 확인하기 전에 묻는다. 확인하면 멈춘다',
    notice.includes('다른 검색의 자동 결제가 기다리고 있습니다') &&
      warning.includes('결제 금액을 확인하면 기다리고 있는 자동 결제가 멈춥니다') &&
      early === 0 &&
      paid().length === 1 &&
      (await page.locator('.note:has-text("자동 결제가 기다리고")').count()) === 0,
    `${notice} → ${warning} (${early}, ${paid().length})`,
  );
  const direct = paid().length;

  // 내 여행 · 알림의 위쪽에서도 기다리는 자동 결제로 갈 수 있다
  await searchOn();
  backend.skip(4000);
  const above = [];
  for (const path of ['/trips', '/notifications']) {
    await page.goto(url(path));
    const said = await text(RESULT);
    above.push(`${said} → ${await page.getAttribute(`${RESULT} a`, 'href').catch(() => '')}`);
    await phone(`${path} 의 자동 결제`);
  }
  ok(
    '내 여행 · 알림: 기다리는 자동 결제가 있으면 위쪽에서 남은 시간 화면으로 잇는다',
    above.every(
      (t) =>
        t.includes('자동 결제가 기다리고 있습니다') &&
        t.endsWith('→ /pay/auto?searchId=5&versionNo=1'),
    ),
    above.join(' | '),
  );
  await page.goto(url('/results?searchId=5&versionNo=1'));
  await page.waitForSelector(`${RESULT} [role="timer"]`, { timeout: 4000 }).catch(() => {});

  // 메일에서 멈추기: 로그인하지 않은 휴대폰에서 메일의 링크를 연다
  const token = 'mock-stop-5'; // 가짜 백엔드가 5번 자동 결제의 메일에 넣은 값
  const stops = () => backend.calls.filter((c) => c.includes('/cancel-by-token'));
  const guest = await open({ viewport: { width: 360, height: 780 } }, backend);
  const leaks = [];
  guest.ctx.on('request', (r) => {
    if (r.isNavigationRequest()) return; // 연 주소 자체. # 뒤는 서버로 가지 않는다
    const sent = [r.url(), r.headers().referer, r.postData()].join(' ');
    if (sent.includes(token)) leaks.push(`${r.method()} ${new URL(r.url()).pathname}`);
  });
  const head = (await guest.page.goto(url(`/auto-payment/stop#token=${token}`))).headers();
  const press = guest.page.getByRole('button', { name: '자동 결제 멈추기' });
  await press.waitFor({ timeout: 4000 }).catch(() => {});
  const opened = {
    href: guest.page.url(),
    stops: stops().length,
    spills: await spills(guest.page),
    meta: await guest.page.evaluate(() =>
      ['robots', 'referrer'].map((n) =>
        [...document.querySelectorAll(`meta[name="${n}"]`)].map((m) => m.content).join(),
      ),
    ),
  };
  ok(
    '메일에서 멈추기: 로그인 없이 열리고, 여는 것만으로는 멈추지 않으며 토큰을 주소에서 지운다',
    opened.href === url('/auto-payment/stop') &&
      opened.stops === 0 &&
      opened.spills.length === 0 &&
      opened.meta[0].includes('noindex') &&
      opened.meta[1] === 'no-referrer' &&
      (!deployed ||
        (head['referrer-policy'] === 'no-referrer' && head['x-robots-tag'] === 'noindex')),
    JSON.stringify(opened),
  );
  await press.focus();
  await guest.page.keyboard.press('Enter');
  const mailed = await guest.page
    .waitForSelector('main h2', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  const kept = await guest.page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, history.state, location.href]),
  );
  await reread();
  await page
    .waitForFunction(() => document.querySelector('.ap-line')?.textContent.includes('멈췄습니다'), {
      timeout: 4000,
    })
    .catch(() => {});
  const seen = await text(RESULT);
  ok(
    '메일에서 멈추기: 누르면 로그인 정보 없이 한 번 보내고, 토큰을 다른 곳에 남기지 않는다. 회원의 화면에도 멈춘 것이 보인다',
    mailed === '자동 결제를 멈췄습니다' &&
      stops().join() === 'POST /auto-payments/cancel-by-token' &&
      leaks.join() === 'POST /auto-payments/cancel-by-token' &&
      !kept.includes(token) &&
      seen.includes('멈췄습니다'),
    `${mailed} ${stops().join()} ${leaks.join()} → ${seen}`,
  );
  await guest.page.reload();
  const lost = await guest.page
    .waitForSelector('main:has-text("다시 열어")', { timeout: 4000 })
    .then((el) => el.textContent())
    .catch(() => '');
  ok(
    '메일에서 멈추기: 새로고침해 토큰이 사라지면 메일의 링크를 다시 열어 달라고 한다',
    lost.includes('링크를 다시 열어 주세요') && (await press.count()) === 0,
    lost,
  );
  await guest.ctx.close();

  await searchOn();
  backend.skip(4000);
  await reread();
  await page.waitForURL('**/pay/auto?searchId=6&versionNo=1', { timeout: 14_000 }).catch(() => {});
  ok(
    '결과 화면의 자동 결제: 그대로 두면 10초 뒤 남은 시간 화면으로 넘어간다',
    at(page, '/pay/auto?searchId=6&versionNo=1'),
    page.url(),
  );
  await page.waitForSelector('.ap-left', { timeout: 4000 }).catch(() => {});
  await page.goBack();
  const returned = await text(RESULT);
  await page.goForward();
  await page.waitForSelector('.ap-left', { timeout: 4000 }).catch(() => {});
  ok(
    '결과 화면의 자동 결제: 뒤로 가기로 돌아오면 다시 넘기지 않는다',
    returned.includes('남은 시간 보기') && !returned.includes('넘어갑니다'),
    returned,
  );
  // 예정 시각은 지났지만 서버가 아직 알아채지 못한 때로 간다
  const [, min, sec] = /(\d)분 (\d\d)초/.exec(await text('.ap-left')) ?? [];
  backend.skip((Number(min) * 60 + Number(sec)) * 1000);
  await reread();
  const starting = await page
    .waitForFunction(
      () => document.querySelector('main')?.textContent.includes('결제를 시작하고'),
      {
        timeout: 4000,
      },
    )
    .then(() => true)
    .catch(() => false);
  ok(
    '남은 시간: 0초가 되면 결제를 시작하고 있다고 적고, 결제를 요청하지 않는다',
    starting && paid().length === direct,
    paid().join(' | '),
  );
  backend.skip(2000);
  await page
    .waitForURL('**/pay/processing?checkoutId=*&searchId=6&versionNo=1', { timeout: 6000 })
    .catch(() => {});
  const paying = page.url();
  backend.skip(60_000);
  await page.waitForURL('**/pay/complete?**', { timeout: 6000 }).catch(() => {});
  ok(
    '남은 시간: 서버가 결제를 시작하면 결제 진행을 거쳐 완료 화면으로 간다. 화면은 결제를 요청하지 않았다',
    paying.includes('/pay/processing?') &&
      page.url().includes('/pay/complete?') &&
      paid().length === direct,
    `${paying} → ${page.url()}`,
  );
  const record = await text('.pnl:has-text("결제 기록")');
  const whole = await text('main');
  ok(
    '결제 완료: 자동 결제로 결제했다고 적고, 회원이 승인했다는 말을 쓰지 않는다',
    record.includes('자동 결제') && !/승인|패스키/.test(whole),
    record || whole,
  );

  // 같은 날짜의 여행이 확정돼 있어 결제하지 않고 끝난다
  await searchOn();
  backend.skip(4000);
  await reread();
  await page
    .waitForFunction(() => document.querySelector('.ap-line')?.textContent.includes('않았습니다'), {
      timeout: 4000,
    })
    .catch(() => {});
  const skipped = await text(RESULT);
  // 주소가 먼저 바뀌고 잠깐은 앞 화면이 남아 있으므로, 앞 화면에 없는 것을 기다린다
  const steps = 'section[aria-label="자동 결제 결과"] a';
  await go(page, '**/pay/auto?searchId=7&versionNo=1', () => page.click(`${RESULT} a`), steps);
  const buttons = await page.locator(steps).allTextContents();
  ok(
    '자동 결제 결과: 결제하지 않은 까닭과 돈이 빠지지 않았다는 것을 결과 화면에서 알리고, 이어서 할 일을 보여 준다',
    ['이미 확정된 여행', '돈이 빠지지 않았습니다'].every((t) => skipped.includes(t)) &&
      buttons.join() === '내 여행 보기,직접 결제,조합 다시 보기',
    `${skipped} → ${buttons.join()}`,
  );
  await page.goto(url('/notifications'));
  const unpaid = page.locator('main li:has-text("결제하지 않았습니다")');
  await unpaid
    .first()
    .waitFor({ timeout: 4000 })
    .catch(() => {});
  const told = await unpaid.allTextContents();
  await go(page, '**/results?searchId=7&versionNo=1', () => unpaid.locator('a').click(), RESULT);
  ok(
    '알림: 결제하지 않고 끝난 자동 결제만 알리고(멈춘 것은 알리지 않는다), 누르면 까닭이 있는 결과 화면으로 간다',
    told.length === 1 &&
      told[0].includes('이유는 결과 화면에서') &&
      (await text(RESULT)).includes('이미 확정된 여행'),
    told.join(' | '),
  );

  // 조건부 자동 결제: 결과 화면 → 조건 정하기 → 서명 → 관리 → 내 여행 → 멈추기
  const offer = 'a:has-text("목표가 정하기")';
  await go(
    page,
    '**/pay/price-watch?searchId=7&versionNo=1',
    () => page.click(offer),
    '#pw-target',
  );
  const day = new Date(Date.now() + (5 * 24 + 9) * 3_600_000).toISOString().slice(0, 10);
  await page.fill('#pw-target', '100000');
  await page.fill('#pw-deadline', day);
  await page.click('.pnl button:has-text("고르기")');
  await page.click('.mdl li:has-text("KIM MINSU") .chk', { timeout: 4000 });
  await page.click('.mdl button:has-text("완료")');
  await phone('조건 정하기');
  const registered = () => backend.calls.filter((c) => c.startsWith('POST /price-watches ')).length;
  await page.locator('.chk:has(#pw-agreed), .chk:has-text("동의합니다")').first().click();
  await page.click('button:has-text("조건 확인")');
  const SIGN_WATCH = 'button:has-text("패스키로 서명하고 시작")';
  await page.waitForSelector(`${SIGN_WATCH}:not([disabled])`, { timeout: 4000 }).catch(() => {});
  const watchTerms = await text('.two-r');
  ok(
    '조건 정하기: 서명하기 전에 서버가 확정한 목표가 · 검색 시각 · 여행자를 보여 준다',
    ['오사카', '100,000원 이하', '매일 09:17 · 21:17', 'KIM MINSU'].every((t) =>
      watchTerms.includes(t),
    ) && registered() === 0,
    watchTerms,
  );
  await page.evaluate(signLikePasskey);
  const STOP_WATCH = 'main button:has-text("멈추기")';
  await go(page, '**/price-watches', () => page.click(SIGN_WATCH), STOP_WATCH);
  const watching = await text('main');
  ok(
    '조건부 자동 결제: 서명하면 걸리고 관리 화면에서 목표가와 다음 확인을 보여 준다',
    registered() === 1 &&
      ['가격 확인 중', '100,000원', '아직 확인하지 않았습니다', '다음 확인'].every((t) =>
        watching.includes(t),
      ),
    watching,
  );
  await phone('조건부 자동 결제 관리');
  await page.goto(url('/trips'));
  const watchLine = 'section[aria-label="조건부 자동 결제"]';
  const lined = await text(watchLine);
  await phone('내 여행의 조건부 자동 결제');
  await go(page, '**/price-watches', () => page.click(`${watchLine} a`), STOP_WATCH);
  await page.click(STOP_WATCH);
  await page
    .waitForSelector('main:has-text("화면에서 멈췄습니다.")', { timeout: 4000 })
    .catch(() => {});
  const ended = await text('main');
  ok(
    '조건부 자동 결제: 내 여행에서 이어지고, 멈추면 지난 내역으로 옮긴다',
    lined.includes('오사카 합계가 100,000원 이하가 되면 결제합니다') &&
      ended.includes('지금 걸어 둔 것이 없습니다.') &&
      ended.includes('화면에서 멈췄습니다.'),
    `${lined} → ${ended}`,
  );
  await ctx.close();
}
