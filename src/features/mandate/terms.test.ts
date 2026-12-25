import { INITIAL_DRAFT, parseAmount, readDraft, validUntilOf, type MandateDraft } from './terms';

const TODAY = '2026-12-01';
const read = (changes: Partial<MandateDraft> = {}) =>
  readDraft({ ...INITIAL_DRAFT, paymentMethodId: 7, ...changes }, TODAY);

describe('결제 권한 등록 폼 검증 (readDraft)', () => {
  it('기본값에 카드만 고르면 보낼 수 있고, 끝 날짜는 보내지 않는다', () => {
    expect(read()).toEqual({
      terms: {
        paymentMethodId: 7,
        perPaymentLimit: 2_000_000,
        monthlyLimit: 5_000_000,
        allowFlight: true,
        allowStay: true,
        allowExperience: false,
        termType: 'ONE_YEAR',
        approvalMode: 'PASSKEY_EVERY_PAYMENT',
      },
    });
  });

  it('직접 정한 유효기간일 때만 끝 날짜를 보낸다', () => {
    expect(read({ termType: 'CUSTOM', validUntil: '2027-03-01' })).toMatchObject({
      terms: { termType: 'CUSTOM', validUntil: '2027-03-01' },
    });
    // 날짜를 적었다가 6개월로 바꿨다
    const changed = read({ termType: 'SIX_MONTHS', validUntil: '2027-03-01' });
    expect(changed).toHaveProperty('terms');
    expect(changed).not.toHaveProperty('terms.validUntil');
  });

  it.each<[string, Partial<MandateDraft>, string[]]>([
    ['카드를 고르지 않음', { paymentMethodId: null }, ['paymentMethodId']],
    ['1회 한도가 0원', { perPaymentLimit: '0' }, ['perPaymentLimit']],
    [
      '한도가 비었거나 숫자가 아님',
      { perPaymentLimit: '', monthlyLimit: '백만' },
      ['perPaymentLimit', 'monthlyLimit'],
    ],
    ['월 한도가 1회 한도보다 작음', { monthlyLimit: '1,999,999' }, ['monthlyLimit']],
    ['허용 항목 없음', { allowFlight: false, allowStay: false }, ['allowedItems']],
    [
      '자동 결제인데 숙소를 허용하지 않음',
      { approvalMode: 'AUTO_AFTER_NOTICE', allowStay: false },
      ['allowedItems'],
    ],
    [
      '자동 결제인데 항공권을 허용하지 않음',
      { approvalMode: 'AUTO_AFTER_NOTICE', allowFlight: false },
      ['allowedItems'],
    ],
    ['끝 날짜가 없음', { termType: 'CUSTOM' }, ['validUntil']],
    ['1년을 넘음', { termType: 'CUSTOM', validUntil: '2027-12-01' }, ['validUntil']],
    ['이미 지남', { termType: 'CUSTOM', validUntil: '2026-11-30' }, ['validUntil']],
  ])('%s', (_, changes, fields) => {
    const result = read(changes);
    expect(Object.keys('errors' in result ? result.errors : {})).toEqual(fields);
  });

  it('자동 결제는 항공권과 숙소를 모두 허용하면 보낼 수 있다', () => {
    expect(read({ approvalMode: 'AUTO_AFTER_NOTICE' })).toHaveProperty(
      'terms.approvalMode',
      'AUTO_AFTER_NOTICE',
    );
  });

  it('월 한도와 1회 한도가 같아도 된다', () => {
    expect(read({ monthlyLimit: '2000000' })).toHaveProperty('terms.monthlyLimit', 2_000_000);
  });
});

it('금액 칸은 쉼표를 빼고 1원 이상의 정수만 읽는다', () => {
  expect(parseAmount(' 1,234,000 ')).toBe(1_234_000);
  for (const wrong of ['', '0', '-1', '1.5', '1e6', '99999999999999999999']) {
    expect(parseAmount(wrong)).toBeNull();
  }
});

it('유효기간의 마지막 날을 미리 보여 줄 수 있다', () => {
  const until = (termType: MandateDraft['termType'], validUntil = '') =>
    validUntilOf({ termType, validUntil }, TODAY);
  expect(until('SIX_MONTHS')).toBe('2027-05-31');
  expect(until('ONE_YEAR')).toBe('2027-11-30');
  expect(until('CUSTOM', '2027-11-30')).toBe('2027-11-30');
  expect(until('CUSTOM')).toBeNull();
});
