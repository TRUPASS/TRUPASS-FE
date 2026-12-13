import type { PaymentMethod } from '@/shared/api/paymentMethod';

const two = (n: number) => String(n).padStart(2, '0');

/** 카드를 부르는 이름: 카드사와 끝 4자리 ("한울카드 ···· 4821") */
export const cardName = ({
  cardCompany,
  cardLast4,
}: Pick<PaymentMethod, 'cardCompany' | 'cardLast4'>) => `${cardCompany} ···· ${cardLast4}`;

/** 카드 종류와 유효기간("12/29"). 유효기간은 PG 가 주지 않으면 뺀다 */
export function cardFacts({
  cardType,
  expiryMonth,
  expiryYear,
}: Pick<PaymentMethod, 'cardType' | 'expiryMonth' | 'expiryYear'>): string[] {
  const kind = cardType === 'CHECK' ? '체크카드' : '신용카드';
  if (expiryMonth === null || expiryYear === null) return [kind];
  return [kind, `유효기간 ${two(expiryMonth)}/${two(expiryYear % 100)}`];
}
