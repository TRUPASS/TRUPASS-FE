const krwFormatter = new Intl.NumberFormat('ko-KR');

/**
 * 원화 표시용 포맷. 금액 계산은 하지 않고 백엔드가 준 값을 그대로 표시만 한다.
 * @example formatKrw(410000) // "410,000원"
 */
export function formatKrw(amount: number): string {
  return `${krwFormatter.format(amount)}원`;
}

/**
 * 차액 표시용 포맷. 부호를 붙인다.
 * @example formatKrwDiff(-12000) // "−12,000원"
 */
export function formatKrwDiff(amount: number): string {
  const sign = amount > 0 ? '+' : amount < 0 ? '−' : '';
  return `${sign}${krwFormatter.format(Math.abs(amount))}원`;
}

/** 주문 금액 표시용 포맷. 원화가 아니면 "원"을 붙이지 않고 통화 코드를 적는다. */
export function formatMoney(amount: number, currency: string): string {
  return currency === 'KRW' ? formatKrw(amount) : `${krwFormatter.format(amount)} ${currency}`;
}
