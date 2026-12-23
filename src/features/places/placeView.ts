// 장소 화면의 패널이 그리는 값. 시안 자료(AREA · ACTS · PLACE_SRC)와 장소 추천 API 응답을 같은 모양으로 바꾼다.
import { apiErrorText, stampText } from '@/features/search/progressText';
import { ApiError } from '@/shared/api/client';
import type { PlaceMapInfo } from '@/shared/api/placeMapInfo';
import type { PlaceRecommendation, RecommendedPlace } from '@/shared/api/queries/places';
import { asset } from '@/shared/lib/assets';
import { ACTS, AREA, PLACE_SRC } from '@/shared/sample/data';
import { brandName } from '@/shared/ui/brandName';
import type { BrandKey } from '@/shared/ui/brands';

/** 바깥 사이트로 이어지는 자리. href 가 없으면 누를 수 없는 글자로 둔다 */
export interface OutLinkView {
  brand?: BrandKey;
  label: string;
  href?: string;
}

/** 웹 검색으로 찾은 후기 한 건 */
export interface ReviewView {
  key: string;
  /** 썸네일 주소. 없으면 같은 크기의 빈 상자 */
  photo?: string | null;
  title: string;
  /** 사이트 마크. 모르는 사이트면 이름만 적는다 */
  brand?: BrandKey;
  site: string;
  href?: string;
}

/** 사진 위에 적는 출처 (Google 지도의 장소 사진). 약관에 따라 그 사진 옆에 "Google Maps" 를 표시한다 */
export interface PhotoCreditView {
  /** 출처를 적을 사진 주소. 사진 후보 가운데 이 주소를 보여 줄 때만 출처를 붙인다 */
  src: string;
  /** Google 지도에서 그 사진을 여는 주소 */
  href: string;
  /** 사진을 올린 사람 */
  author?: string;
}

/** Google Maps 에서 받은 값. 약관에 따라 다른 값과 나눠, 출처(by)와 한 덩어리로 보여 준다 */
export interface GoogleFactsView {
  by: string;
  /** 실제 길로 걸어가는 시간 */
  walk?: string;
  /** href 가 없으면 누를 수 없는 글자로 둔다 */
  rating?: { value: string; count?: string; href?: string };
}

/** 장소 한 줄 */
export interface PlaceRowView {
  no: number;
  name: string;
  /** 현지 표기 (国立西洋美術館) */
  localName?: string | null;
  kind?: string | null;
  why?: string | null;
  fit?: string | null;
  /** 직선거리로 어림한 시간과 거리. google.walk 가 있으면 그것을 대신 보여 준다 */
  walk: string;
  dist: string;
  google?: GoogleFactsView;
  /** 사진 후보. 앞에서부터 불러 보고, 없거나 모두 실패하면 같은 크기의 빈 상자 */
  photo: string[];
  /** 대표 사진이 Google 지도 사진일 때의 출처 */
  photoCredit?: PhotoCreditView;
  rate?: string;
  cnt?: string;
  links: OutLinkView[];
  reviews: ReviewView[];
}

export interface PlaceGroupView {
  key: string;
  title: string;
  sub?: string | null;
  items: PlaceRowView[];
}

export interface PlacesView {
  count: number;
  /** 검색한 시각 (2026.11.10 14:06) */
  at?: string;
  groups: PlaceGroupView[];
  /** 아래 안내 문장 */
  notes: string[];
}

/** 활동 한 줄 */
export interface ActView {
  key: string;
  title: string;
  fit: string;
  d: string;
  /** 걸리는 시간. google.walk 가 있으면 그것을 대신 보여 준다 */
  time: string;
  google?: GoogleFactsView;
  /** 사진 후보. 앞에서부터 불러 보고, 없거나 모두 실패하면 같은 크기의 빈 상자 */
  photo: string[];
  /** 대표 사진이 Google 지도 사진일 때의 출처 */
  photoCredit?: PhotoCreditView;
  links: OutLinkView[];
}

/** 검색 출처 한 줄: 쓰임 · 회사 마크(또는 이름) · 건수 */
export interface SourceRowView {
  use: string;
  brands: BrandKey[];
  names?: string[];
  count: string;
}

/** 출처 목록의 링크 한 건 */
export interface SourceLinkView {
  no: number;
  title: string;
  href: string;
}

export interface SourcesView {
  at?: string;
  rows: SourceRowView[];
  links?: SourceLinkView[];
}

/** 좌표로 Google 지도 열기 */
export const mapsPointUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/search/?api=1&query=${lat}%2C${lng}`;

/** 검색어로 Google 지도 열기 */
export const mapsSearchUrl = (query: string) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;

/** 숙소를 Google 지도에서 여는 주소: 좌표가 있으면 좌표, 없으면 이름과 도시 */
export function hotelMapUrl(
  hotel: { name: string; lat: number | null; lng: number | null },
  city?: string | null,
): string {
  if (hotel.lat != null && hotel.lng != null) return mapsPointUrl(hotel.lat, hotel.lng);
  return mapsSearchUrl([hotel.name, city].filter(Boolean).join(' '));
}

/** 목록에서 장소 줄을 번호로 찾는 id. 지도의 번호 마커를 누르면 같은 번호의 줄로 옮길 때 쓴다 */
export const placeRowId = (no: number) => `place-${no}`;

// ───────── 시안 자료 ─────────

/** 시안의 추천 장소 */
export function samplePlaces(): PlacesView {
  return {
    count: AREA.groups.reduce((n, g) => n + g.items.length, 0),
    at: AREA.at,
    groups: AREA.groups.map((g) => ({
      key: g.key,
      title: g.title,
      sub: g.sub,
      items: g.items.map((p) => ({
        no: p.no,
        name: p.name,
        kind: p.kind,
        why: p.why,
        fit: p.fit,
        walk: p.walk,
        dist: p.dist,
        photo: [asset(p.photo)],
        rate: p.rate,
        cnt: p.cnt,
        links: [{ brand: p.site, label: brandName(p.site) }],
        reviews: p.rv.map((r) => ({
          key: r.photo,
          photo: asset(r.photo),
          title: r.t,
          brand: r.s,
          site: brandName(r.s),
        })),
      })),
    })),
    notes: [
      '평점과 후기 수, 후기 제목은 시안용 예시 값입니다. 장소 사진과 후기 썸네일은 Wikimedia Commons 자료입니다(라이선스는 각 사진 원문 참고).',
    ],
  };
}

/** 시안의 추천 활동 */
export function sampleActs(): ActView[] {
  return ACTS.map((a) => ({
    key: a.t,
    title: a.t,
    fit: a.fit,
    d: a.d,
    time: a.time,
    photo: [asset(a.photo)],
    links: [{ brand: 'googlemaps', label: 'Google 지도에서 경로 보기' }, { label: '후기 검색' }],
  }));
}

/** 시안의 검색 출처 */
export function sampleSources(): SourcesView {
  return {
    at: AREA.at,
    rows: PLACE_SRC.map(([use, brands, count]) => ({ use, brands, count })),
  };
}

// ───────── 장소 추천 API ─────────

/** 이 도메인과 그 하위 도메인 (naver.com · blog.naver.com) */
const domainOf = (domain: string) => new RegExp(`(^|\\.)${domain.replaceAll('.', '\\.')}$`);
/** 나라별 도메인까지 (tripadvisor.com · tripadvisor.co.kr · tripadvisor.jp · tripadvisor.com.au) */
const anyTldOf = (name: string) =>
  new RegExp(`(^|\\.)${name}\\.(com|[a-z]{2}|co\\.[a-z]{2}|com\\.[a-z]{2})$`);

/** 회사 마크를 붙이는 호스트. 이름이나 주소에 글자가 들어 있기만 한 곳(naver.com.evil.example, 블로그 이름)에는 붙이지 않는다 */
const SITE_BRANDS: [host: RegExp, brand: BrandKey][] = [
  [domainOf('naver.com'), 'naver'],
  [anyTldOf('tripadvisor'), 'tripadvisor'],
  [domainOf('tabelog.com'), 'tabelog'],
  [anyTldOf('google'), 'googlemaps'],
  [domainOf('booking.com'), 'bookingdotcom'],
  [anyTldOf('expedia'), 'expedia'],
  [domainOf('trip.com'), 'tripdotcom'],
  [domainOf('hotels.com'), 'hotelsdotcom'],
];

/** API 가 준 바깥 주소(링크 · 썸네일)는 http · https 만 쓴다. 그 밖(javascript: · data: 등)이거나 깨진 주소면 undefined */
export function safeUrl(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const { protocol } = new URL(url);
    return protocol === 'http:' || protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Google 지도 주소의 호스트. google.com 은 /maps 경로만 지도다 */
const MAPS_HOSTS = ['maps.google.com', 'maps.app.goo.gl'];
const MAPS_PATH_HOSTS = ['google.com', 'www.google.com', 'goo.gl'];

/**
 * Google 지도 주소인가 (https 이고 google.com/maps · maps.google.com · maps.app.goo.gl · goo.gl/maps).
 * 백엔드는 https://www.google.com/maps/search/?api=1&query=… 로 만든다. 아니면 Google 지도 마크를 붙이지 않는다
 */
export function isGoogleMapsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const { protocol, hostname, pathname } = new URL(url);
    if (protocol !== 'https:') return false;
    if (MAPS_HOSTS.includes(hostname)) return true;
    return MAPS_PATH_HOSTS.includes(hostname) && /^\/maps(\/|$)/.test(pathname);
  } catch {
    return false;
  }
}

/** 지도 링크: Google 지도 주소면 마크와 함께 label, 아니면 마크 없이 plain */
function mapLink(href: string, label: string, plain: string): OutLinkView {
  return isGoogleMapsUrl(href) ? { brand: 'googlemaps', label, href } : { label: plain, href };
}

function hostOf(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

/** 사이트 호스트(사이트 이름이 호스트인 경우 포함)로 회사 마크를 고른다. 모르는 사이트면 undefined */
export function siteBrand(...names: (string | null | undefined)[]): BrandKey | undefined {
  for (const name of names) {
    const host = name?.trim().toLowerCase().replace(/\.+$/, '');
    if (!host) continue;
    const hit = SITE_BRANDS.find(([domain]) => domain.test(host));
    if (hit) return hit[1];
  }
  return undefined;
}

/** 사이트를 화면에 적는 이름: 아는 회사면 한글 이름, 아니면 받은 이름이나 주소의 호스트 */
function siteLabel(brand: BrandKey | undefined, siteName: string | null, url: string): string {
  if (brand) return brandName(brand);
  return siteName?.trim() || hostOf(url) || url;
}

/**
 * 장소 사진 후보: 대표 사진 → 썸네일 → 후기 썸네일(쓸 수 있는 것 모두, 후기 순서).
 * http · https 가 아니거나 깨진 주소는 빼고, 같은 주소는 한 번만 둔다
 */
export function placePhotosOf(p: RecommendedPlace): string[] {
  // 후기 썸네일은 앞 것이 막히거나 깨져도 다음 것을 보이도록 모두 후보로 둔다
  const reviews = p.reviews.map((r) => safeUrl(r.thumbnailUrl));
  const list = [safeUrl(p.photoUrl), safeUrl(p.photoThumbnailUrl), ...reviews];
  return [...new Set(list.filter((u): u is string => !!u))];
}

/** 대표 사진의 출처 값 가운데 Google 지도 사진 */
const GOOGLE_MAPS_PHOTO = 'GOOGLE_MAPS';

/**
 * Google 지도 사진의 출처. 대표 사진이 Google 지도 사진이고 사진 주소와 여는 주소를 모두 쓸 수 있을 때만 만든다.
 * 다른 출처(이미지 검색)이거나 출처 값이 없으면(옛 응답) undefined 이고, 화면은 사진만 그린다
 */
export function photoCreditOf(p: RecommendedPlace): PhotoCreditView | undefined {
  if (p.photoSource !== GOOGLE_MAPS_PHOTO) return undefined;
  const src = safeUrl(p.photoUrl);
  const href = safeUrl(p.photoPageUrl);
  if (!src || !href) return undefined;
  const author = p.photoAuthor?.trim();
  return author ? { src, href, author } : { src, href };
}

/** 이 장소의 Google Maps 값. 하나도 없으면 undefined */
function googleOf(
  p: RecommendedPlace,
  info: PlaceMapInfo | undefined,
): GoogleFactsView | undefined {
  const { walk, rating } = info?.places.get(p.no) ?? {};
  if (!info || (!walk && !rating)) return undefined;
  return {
    by: info.attribution,
    // 추천 응답의 거리는 직선거리라 Google 의 값과 섞지 않는다
    walk: walk ? walk.text + (walk.distance ? ` (${walk.distance})` : '') : undefined,
    rating: rating
      ? {
          value: rating.value.toFixed(1),
          count: rating.count?.toLocaleString('ko-KR'),
          href: rating.url && isGoogleMapsUrl(rating.url) ? rating.url : undefined,
        }
      : undefined,
  };
}

function placeRowOf(p: RecommendedPlace, info: PlaceMapInfo | undefined): PlaceRowView {
  const links: OutLinkView[] = [];
  const mapUrl = safeUrl(p.mapUrl);
  const website = safeUrl(p.website);
  if (mapUrl) links.push(mapLink(mapUrl, brandName('googlemaps'), '지도'));
  if (website) links.push({ label: '웹사이트', href: website });
  return {
    no: p.no,
    name: p.name,
    localName: p.localName,
    kind: p.kind,
    why: p.why,
    fit: p.fit,
    walk: p.walk,
    dist: p.distance,
    google: googleOf(p, info),
    photo: placePhotosOf(p),
    photoCredit: photoCreditOf(p),
    links,
    reviews: p.reviews.map((r, i) => {
      // 링크가 있으면 그 호스트로만 고른다. 받은 사이트 이름은 링크가 없을 때만 본다 (이름과 실제로 가는 곳이 다를 수 있다)
      // 링크는 화면에 거는 href 와 같은 기준이다 (http · https 가 아니거나 깨진 주소면 링크가 없는 것)
      const named = safeUrl(r.url) ? siteBrand(hostOf(r.url)) : siteBrand(r.siteName);
      // Google 지도 마크는 주소가 Google 지도일 때만 붙인다
      const brand = named === 'googlemaps' && !isGoogleMapsUrl(r.url) ? undefined : named;
      return {
        key: `${i}.${r.url}`,
        photo: safeUrl(r.thumbnailUrl) ?? null,
        title: r.title,
        brand,
        site: siteLabel(brand, r.siteName, r.url),
        href: safeUrl(r.url),
      };
    }),
  };
}

/** 추천 장소: 받은 묶음과 번호 그대로. info 가 있으면 평점과 실제 도보 시간을 더한다 */
export function placesViewOf(r: PlaceRecommendation, info?: PlaceMapInfo): PlacesView {
  const groups = r.groups.map((g) => ({
    key: g.key,
    title: g.title,
    sub: g.sub,
    items: g.places.map((p) => placeRowOf(p, info)),
  }));
  // 실제 도보 시간을 하나라도 보여 주면 그 안내도 함께 적는다
  const walked = groups.some((g) => g.items.some((p) => p.google?.walk));
  return {
    count: r.placeCount,
    at: stampText(r.createdAt),
    groups,
    notes: [...r.notices, r.dataNotice, walked ? info?.walkNotice : null].filter(
      (t): t is string => !!t?.trim(),
    ),
  };
}

/** 추천 활동: 요청사항과 맞는(fit 이 있는) 장소. info 가 있으면 실제 도보 시간으로 적는다 (평점은 장소 목록에만 둔다) */
export function actsViewOf(r: PlaceRecommendation, info?: PlaceMapInfo): ActView[] {
  return r.groups
    .flatMap((g) => g.places)
    .filter((p): p is RecommendedPlace & { fit: string } => !!p.fit)
    .map((p) => {
      const links: OutLinkView[] = [];
      const mapUrl = safeUrl(p.mapUrl);
      if (mapUrl) links.push(mapLink(mapUrl, 'Google 지도에서 보기', '지도에서 보기'));
      const review = safeUrl(p.reviews[0]?.url);
      if (review) links.push({ label: '후기 보기', href: review });
      const google = googleOf(p, info);
      return {
        key: String(p.no),
        title: p.name,
        fit: p.fit,
        d: p.why ?? '',
        time: p.walk,
        google: google?.walk ? { by: google.by, walk: google.walk } : undefined,
        photo: placePhotosOf(p),
        photoCredit: photoCreditOf(p),
        links,
      };
    });
}

/** 웹 근거 엔진 값(searxng · tavily · exa · mock)을 화면에 쓰는 이름으로 */
const ENGINE_NAMES: Record<string, string> = {
  searxng: 'SearXNG',
  tavily: 'Tavily',
  exa: 'Exa',
  mock: '예시 데이터',
};
const engineName = (engine: string) => ENGINE_NAMES[engine.toLowerCase()] ?? engine;

/** 검색 출처: 장소 데이터 · 후기 사이트 · 웹 검색 건수와 출처 링크 */
export function sourcesViewOf(r: PlaceRecommendation): SourcesView {
  const s = r.sourceSummary;
  const brands: BrandKey[] = [];
  const names: string[] = [];
  for (const site of s.reviewSites) {
    const brand = siteBrand(site);
    if (brand) {
      if (!brands.includes(brand)) brands.push(brand);
    } else if (!names.includes(site)) names.push(site);
  }
  return {
    at: stampText(r.createdAt),
    rows: [
      {
        use: '지도와 장소',
        brands: [],
        names: [s.placeData ?? '장소 데이터'],
        count: `${s.placeCount}곳`,
      },
      { use: '후기', brands, names, count: `${s.reviewCount}건` },
      {
        use: '웹 검색',
        brands: [],
        names: s.webEngine ? [engineName(s.webEngine)] : [],
        count: `${s.webSourceCount}건`,
      },
    ],
    // http · https 가 아닌 출처 주소는 링크로 두지 않는다
    links: r.sources.flatMap((src) => {
      const href = safeUrl(src.url);
      if (!href) return [];
      return [
        { no: src.no, title: src.title?.trim() || src.siteName || hostOf(href) || href, href },
      ];
    }),
  };
}

// ───────── 오류 ─────────

const PLACE_ERROR_TEXT: Record<string, string> = {
  PLACE422_1: '이 도시는 아직 장소 추천을 지원하지 않습니다.',
  PLACE404_1: '이 도시의 장소 데이터를 준비 중입니다.',
  PLACE422_2: '숙소 위치를 찾지 못해 주변 장소를 추천할 수 없습니다.',
  PLACE429_1: '오늘 받을 수 있는 장소 추천 횟수를 모두 썼습니다. 내일 다시 시도해 주세요.',
  PLACE409_1: '장소 추천을 만들고 있습니다. 잠시 뒤 다시 시도해 주세요.',
};

/** 장소 추천 오류를 화면 문장으로. 모르는 오류는 서버 메시지나 기본 안내 */
export function placeErrorText(
  error: unknown,
  fallback = '추천 장소를 불러오지 못했습니다.',
): string {
  const known = error instanceof ApiError && error.code ? PLACE_ERROR_TEXT[error.code] : undefined;
  return known ?? apiErrorText(error, fallback);
}
