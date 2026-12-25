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

export async function autoPaymentFlow({ open, url, ok, go, at, spills, desktop }) {
  const backend = createFakeBackend();
  backend.addMember('traveler');
  const { ctx, page } = await open(desktop, backend);
  const text = (selector) =>
    page
      .waitForSelector(selector, { timeout: 4000 })
      .then((el) => el.textContent())
      .catch(() => '');

  await page.goto(url('/login'));
  await page.waitForSelector('.auth-gsi .fake-gsi', { timeout: 4000 }).catch(() => {});
  await go(page, '**/search', () => page.click('.auth-gsi .fake-gsi'), '.ask');

  // 결제 권한: 닫힌 서버에서는 고를 것이 두 가지다
  const AUTO = /3분 뒤 자동 결제/;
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
  await go(page, '**/search/progress?**', () => last.press('Enter'), '.srch-ap');
  const running = await text('.srch-ap');
  ok(
    '자동 결제 스위치: 켜고 시작하면 검색 중 화면에 "자동 결제 켜짐"이 보인다',
    started() === 1 && running.includes('자동 결제 켜짐') && running.includes('멈추기'),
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
  await ctx.close();
}
