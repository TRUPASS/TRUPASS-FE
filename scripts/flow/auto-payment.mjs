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
  await ctx.close();
}
