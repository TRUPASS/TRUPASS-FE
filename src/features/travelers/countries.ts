// 국적 · 여권 발급 국가 고르기. 코드는 백엔드 검증(Locale.getISOCountries(), JDK 25)과 같은 ISO 3166-1 alpha-2 249개다.
// 여기에 없는 코드(예: ZZ)는 백엔드가 COMMON400_1 로 거절한다.

/** 백엔드가 받는 국가 코드 */
// prettier-ignore
export const COUNTRY_CODES: readonly string[] = [
  'AD', 'AE', 'AF', 'AG', 'AI', 'AL', 'AM', 'AO', 'AQ', 'AR', 'AS', 'AT', 'AU', 'AW', 'AX', 'AZ',
  'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BL', 'BM', 'BN', 'BO', 'BQ', 'BR', 'BS',
  'BT', 'BV', 'BW', 'BY', 'BZ', 'CA', 'CC', 'CD', 'CF', 'CG', 'CH', 'CI', 'CK', 'CL', 'CM', 'CN',
  'CO', 'CR', 'CU', 'CV', 'CW', 'CX', 'CY', 'CZ', 'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ', 'EC', 'EE',
  'EG', 'EH', 'ER', 'ES', 'ET', 'FI', 'FJ', 'FK', 'FM', 'FO', 'FR', 'GA', 'GB', 'GD', 'GE', 'GF',
  'GG', 'GH', 'GI', 'GL', 'GM', 'GN', 'GP', 'GQ', 'GR', 'GS', 'GT', 'GU', 'GW', 'GY', 'HK', 'HM',
  'HN', 'HR', 'HT', 'HU', 'ID', 'IE', 'IL', 'IM', 'IN', 'IO', 'IQ', 'IR', 'IS', 'IT', 'JE', 'JM',
  'JO', 'JP', 'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KY', 'KZ', 'LA', 'LB', 'LC',
  'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY', 'MA', 'MC', 'MD', 'ME', 'MF', 'MG', 'MH', 'MK',
  'ML', 'MM', 'MN', 'MO', 'MP', 'MQ', 'MR', 'MS', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ', 'NA',
  'NC', 'NE', 'NF', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NU', 'NZ', 'OM', 'PA', 'PE', 'PF', 'PG',
  'PH', 'PK', 'PL', 'PM', 'PN', 'PR', 'PS', 'PT', 'PW', 'PY', 'QA', 'RE', 'RO', 'RS', 'RU', 'RW',
  'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SH', 'SI', 'SJ', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS',
  'ST', 'SV', 'SX', 'SY', 'SZ', 'TC', 'TD', 'TF', 'TG', 'TH', 'TJ', 'TK', 'TL', 'TM', 'TN', 'TO',
  'TR', 'TT', 'TV', 'TW', 'TZ', 'UA', 'UG', 'UM', 'US', 'UY', 'UZ', 'VA', 'VC', 'VE', 'VG', 'VI',
  'VN', 'VU', 'WF', 'WS', 'YE', 'YT', 'ZA', 'ZM', 'ZW',
];

/** 목록 맨 위에 둘 나라: 기본값 한국과 자주 가는 나라 */
export const PINNED_COUNTRIES: readonly string[] = [
  'KR',
  'JP',
  'CN',
  'TW',
  'HK',
  'TH',
  'VN',
  'SG',
  'US',
];

/** 기본 국적 · 발급 국가 */
export const DEFAULT_COUNTRY = 'KR';

let names: Intl.DisplayNames | null | undefined;
/** 국가 코드의 한국어 이름 (예: KR → 대한민국). 이름을 모르면 코드 그대로 */
export function countryName(code: string): string {
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(['ko'], { type: 'region' });
    } catch {
      names = null;
    }
  }
  try {
    return names?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** 고르는 칸의 목록: 자주 가는 나라 다음에 나머지를 이름 순으로 */
export function countryOptions(): { pinned: string[]; rest: string[] } {
  const rest = COUNTRY_CODES.filter((c) => !PINNED_COUNTRIES.includes(c)).sort((a, b) =>
    countryName(a).localeCompare(countryName(b), 'ko'),
  );
  return { pinned: [...PINNED_COUNTRIES], rest };
}

/** 백엔드가 받는 국가 코드인가 (소문자도 대문자로 바꿔 본다) */
export const isCountryCode = (code: string) => COUNTRY_CODES.includes(code.trim().toUpperCase());
