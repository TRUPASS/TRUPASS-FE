// 장소 추천 목 응답. 도쿄 우에노(숙소 H4 우에노 스테이 인 주변)의 장소 9곳을 실제 응답 모양으로 만든다.
// 거리와 도보 시간은 고른 숙소의 좌표에서 다시 잰다. 후기 링크는 각 사이트의 검색 결과로 둔다.
import type { Schemas } from '@/shared/api/client';
import { asset } from '@/shared/lib/assets';
import type { MockSearch } from './search';

type PlaceRecommendation = Schemas['PlaceRecommendation'];
type RecommendedPlace = Schemas['RecommendedPlace'];
type Combination = Schemas['Combination'];

/** 장소 추천을 만들 때 쓰는 목 시나리오와 그 오류 */
export const PLACE_SCENARIO_ERRORS = {
  placesUnsupported: [422, 'PLACE422_1', '아직 장소 추천을 지원하지 않는 도시입니다.'],
  placesNoData: [404, 'PLACE404_1', '이 도시의 장소 데이터가 없습니다.'],
  placesNoCoords: [422, 'PLACE422_2', '숙소 좌표가 없어 주변 장소를 추천할 수 없습니다.'],
  placesBusy: [409, 'PLACE409_1', '장소 추천을 만들고 있습니다. 잠시 뒤 다시 시도해 주세요.'],
  placesLimit: [
    429,
    'PLACE429_1',
    '오늘 장소 추천을 받을 수 있는 횟수를 모두 썼습니다. 내일 다시 시도해 주세요.',
  ],
} as const;

/** 목 서버에 남는 추천 한 건 (검색 한 버전에 가장 최근 하나) */
export interface MockPlaces {
  recommendation: PlaceRecommendation;
  /** 지금까지 보낸 수정 요청 (오래된 것부터) */
  revisions: string[];
}

type Review = [site: 'naver' | 'tripadvisor' | 'tabelog', title: string];

interface Seed {
  group: 'fit' | 'sight' | 'food';
  name: string;
  localName: string | null;
  nameAlt: string | null;
  kind: string;
  category: string;
  why: string;
  fit: string | null;
  lat: number;
  lng: number;
  website: string | null;
  /** 대표 사진 (src/assets/photos 아래 시안 사진). 없으면 사진 없음 */
  photo?: string;
  /** 사진 출처. 적지 않으면 이미지 검색(IMAGE_SEARCH). GOOGLE_MAPS 면 화면이 사진 위에 출처를 적는다 */
  photoSource?: 'GOOGLE_MAPS';
  /** Google 지도 사진을 올린 사람 */
  photoAuthor?: string;
  reviews: Review[];
}

const SEEDS: Seed[] = [
  {
    group: 'fit',
    name: '국립서양미술관',
    localName: '国立西洋美術館',
    nameAlt: 'The National Museum of Western Art',
    kind: '미술관, 세계유산',
    category: 'museum',
    why: '르 코르뷔지에가 설계한 본관',
    fit: '건축물 탐방',
    lat: 35.7154,
    lng: 139.7758,
    website: 'https://www.nmwa.go.jp/',
    photo: 'nmwa.jpg',
    reviews: [
      ['naver', '본관 건축과 상설전 관람 후기'],
      ['tripadvisor', '앞뜰 조각과 건물 외관 사진'],
    ],
  },
  {
    group: 'fit',
    name: '도쿄도 미술관',
    localName: '東京都美術館',
    nameAlt: 'Tokyo Metropolitan Art Museum',
    kind: '미술관',
    category: 'museum',
    why: '마에카와 구니오가 설계한 기획전 중심 미술관',
    fit: '미술관',
    lat: 35.7172,
    lng: 139.7729,
    website: 'https://www.tobikan.jp/',
    photo: 'tobikan.jpg',
    reviews: [
      ['naver', '기획전 관람과 입구 조형물 사진'],
      ['tripadvisor', '벽돌 외관과 중정 둘러보기'],
    ],
  },
  {
    group: 'fit',
    name: '도쿄 국립박물관',
    localName: '東京国立博物館',
    nameAlt: 'Tokyo National Museum',
    kind: '박물관',
    category: 'museum',
    why: '본관 일본 미술 상설전과 호류지 보물관',
    fit: '미술관',
    lat: 35.7188,
    lng: 139.7765,
    website: 'https://www.tnm.jp/',
    photo: 'tnm.jpg',
    reviews: [
      ['naver', '고고 유물 전시실 관람 후기'],
      ['tripadvisor', '병풍 전시실 사진 후기'],
    ],
  },
  {
    group: 'sight',
    name: '시노바즈 연못',
    localName: '不忍池',
    nameAlt: 'Shinobazu Pond',
    kind: '우에노 공원 산책로',
    category: 'park',
    why: '연못 둘레를 도는 산책로',
    fit: null,
    lat: 35.7122,
    lng: 139.771,
    website: null,
    // 이미지 검색에 사진이 없어 Google 지도 사진으로 채운 곳의 예시. 사진은 다른 곳과 같이 앱에 든 시안 사진이다
    photo: 'shinobazu.jpg',
    photoSource: 'GOOGLE_MAPS',
    photoAuthor: 'Guilhem Vellut',
    reviews: [
      ['naver', '연잎이 덮인 여름 연못 산책'],
      ['tripadvisor', '연못 너머로 보이는 시내 풍경'],
    ],
  },
  {
    group: 'sight',
    name: '우에노 도쇼구',
    localName: '上野東照宮',
    nameAlt: 'Ueno Toshogu Shrine',
    kind: '신사',
    category: 'shrine',
    why: '에도 시대에 지은 금색 사전과 가라몬',
    fit: null,
    lat: 35.7154,
    lng: 139.7711,
    website: null,
    photo: 'toshogu.jpg',
    reviews: [['naver', '금색 가라몬을 가까이서 본 사진']],
  },
  {
    group: 'sight',
    name: '우에노 동물원',
    localName: '恩賜上野動物園',
    nameAlt: 'Ueno Zoo',
    kind: '동물원',
    category: 'zoo',
    why: '1882년에 문을 연 일본에서 가장 오래된 동물원',
    fit: null,
    lat: 35.7163,
    lng: 139.7717,
    website: 'https://www.tokyo-zoo.net/zoo/ueno/',
    reviews: [
      ['naver', '정문 매표소와 입장 안내'],
      ['tripadvisor', '입장 줄이 늘어선 정문 사진'],
    ],
  },
  {
    group: 'food',
    name: '소바도코로 하나미즈',
    localName: null,
    nameAlt: null,
    kind: '소바, 1인 1,500엔대',
    category: 'restaurant',
    why: '점심부터 여는 자루소바 집',
    fit: null,
    lat: 35.7124,
    lng: 139.7812,
    website: null,
    reviews: [
      ['tabelog', '자루소바 점심 세트 후기'],
      ['naver', '김을 올린 자루소바 사진'],
    ],
  },
  {
    group: 'food',
    name: '돈카츠 야마베',
    localName: null,
    nameAlt: null,
    kind: '돈카츠, 1인 2,000엔대',
    category: 'restaurant',
    why: '숙소에서 가장 가까운 음식점',
    fit: null,
    lat: 35.7116,
    lng: 139.78,
    website: null,
    photo: 'tonkatsu.jpg',
    reviews: [['tabelog', '로스카츠 정식 후기']],
  },
  {
    group: 'food',
    name: '야키토리 도리신',
    localName: null,
    nameAlt: null,
    kind: '꼬치구이, 1인 2,500엔대',
    category: 'restaurant',
    why: '저녁에 여는 카운터석 가게',
    fit: null,
    lat: 35.7139,
    lng: 139.7806,
    website: null,
    reviews: [],
  },
];

const GROUPS = [
  { key: 'fit', title: '요청 맞춤', sub: '미술관과 건축물 탐방', radiusMeters: 2000 },
  { key: 'sight', title: '많이 찾는 명소', sub: '숙소 2km 이내', radiusMeters: 2000 },
  { key: 'food', title: '주변 음식점', sub: '도보 5분 이내', radiusMeters: 500 },
] as const;

const SITE = {
  naver: {
    siteName: 'blog.naver.com',
    url: (q: string) => `https://search.naver.com/search.naver?query=${encodeURIComponent(q)}`,
  },
  tripadvisor: {
    siteName: 'tripadvisor.co.kr',
    url: (q: string) => `https://www.tripadvisor.co.kr/Search?q=${encodeURIComponent(q)}`,
  },
  tabelog: {
    siteName: 'tabelog.com',
    url: (q: string) => `https://tabelog.com/rstLst/?sk=${encodeURIComponent(q)}`,
  },
} as const;

/** 두 좌표 사이 거리(m) */
function meters(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371000 * 2 * Math.asin(Math.sqrt(h)));
}

const distanceText = (m: number) =>
  m < 1000 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`;

/** 목 사진 주소: 앱에 들어 있는 시안 사진을 절대 주소로 (바깥 사진은 걸지 않는다) */
const photoUrlOf = (file: string) => new URL(asset(`photos/${file}`), location.origin).href;

/**
 * 추천 장소의 평점과 실제 도보 시간. 백엔드처럼 둘 중 하나만 있거나 둘 다 없는(목록에서 빠지는) 장소도 섞는다:
 * 번호를 4로 나눈 나머지가 1이면 둘 다, 2면 도보만, 3이면 평점만, 0이면 없다
 */
export function placeMapInfoFor(r: PlaceRecommendation): Schemas['PlaceMapInfo'] {
  const places = r.groups
    .flatMap((g) => g.places)
    .filter((p) => p.no % 4 !== 0)
    .map((p): Schemas['PlaceMapInfoItem'] => {
      const rated = p.no % 4 !== 2;
      const walked = p.no % 4 !== 3;
      const m = Math.round(p.distanceMeters * 1.4);
      const walkMinutes = Math.max(1, Math.ceil(m / 70));
      return {
        no: p.no,
        rating: rated ? 4 + (p.no % 10) / 10 : null,
        ratingCount: rated ? 1000 + p.no * 137 : null,
        ratingUrl: rated ? `https://maps.google.com/?cid=${1000 + p.no}` : null,
        walkMinutes: walked ? walkMinutes : null,
        walk: walked ? `도보 ${walkMinutes}분` : null,
        distance: walked ? distanceText(m) : null,
      };
    });
  return {
    recommendationNo: r.recommendationNo,
    attribution: 'Google Maps',
    walkNotice: places.some((p) => p.walk)
      ? '도보 경로는 베타 버전이며 보도나 보행자 길이 빠져 있을 수 있습니다.'
      : null,
    places,
  };
}

/** 목 추천을 만든다. 숙소 좌표가 없으면 null (PLACE422_2) */
export function placeRecommendationFor(
  s: MockSearch,
  c: Combination,
  recommendationNo: number,
  revisions: string[],
  at: number,
): PlaceRecommendation | null {
  const { latitude: lat, longitude: lng } = c.stay;
  if (lat == null || lng == null) return null;
  const sources: Schemas['PlaceSource'][] = [];
  let no = 0;
  const groups = GROUPS.map((g) => ({
    ...g,
    places: SEEDS.filter((p) => p.group === g.key).map((p): RecommendedPlace => {
      no += 1;
      const m = meters(lat, lng, p.lat, p.lng);
      const walkMinutes = Math.max(1, Math.round((m * 1.25) / 80));
      const query = `${p.localName ?? p.name} 후기`;
      const mapUrl = `https://www.google.com/maps/search/?api=1&query=${p.lat}%2C${p.lng}`;
      const google = p.photoSource === 'GOOGLE_MAPS';
      const reviews = p.reviews.map(([site, title]) => ({
        url: SITE[site].url(query),
        title,
        siteName: SITE[site].siteName,
        thumbnailUrl: null,
        thumbnailSource: null,
        postedAt: null,
      }));
      const evidenceNos = reviews.map((r) => {
        sources.push({
          no: sources.length + 1,
          url: r.url,
          title: r.title,
          siteName: r.siteName,
          usage: 'AI_INPUT',
        });
        return sources.length;
      });
      return {
        no,
        name: p.name,
        localName: p.localName,
        nameAlt: p.nameAlt,
        kind: p.kind,
        why: p.why,
        fit: p.fit,
        category: p.category,
        latitude: p.lat,
        longitude: p.lng,
        distanceMeters: m,
        distance: distanceText(m),
        walkMinutes,
        walk: `도보 약 ${walkMinutes}분`,
        website: p.website,
        mapUrl,
        address: null,
        evidenceNos,
        // 사진이 있는 곳은 대표 사진 · 썸네일 · 사진이 실린 문서를 채우고, 없는 곳은 null
        photoUrl: p.photo ? photoUrlOf(p.photo) : null,
        // Google 지도 사진은 썸네일이 없고, 사진이 실린 곳은 Google 지도다
        photoThumbnailUrl: p.photo && !google ? photoUrlOf(p.photo) : null,
        photoPageUrl: p.photo ? (google ? mapUrl : p.website) : null,
        photoSource: p.photo ? (p.photoSource ?? 'IMAGE_SEARCH') : null,
        photoAuthor: (p.photo && p.photoAuthor) || null,
        reviews,
      };
    }),
  }));
  const places = groups.flatMap((g) => g.places);
  return {
    searchId: s.searchId,
    versionNo: s.versionNo,
    recommendationNo,
    createdAt: new Date(at).toISOString(),
    hotel: {
      stayOfferId: c.stay.stayOfferId,
      name: c.stay.hotelName,
      address: c.stay.address,
      latitude: lat,
      longitude: lng,
      current: true,
    },
    area: '上野',
    areaKo: '우에노',
    request: s.experienceSentence,
    revisions,
    phrases: ['미술관', '건축물 탐방'],
    selectedBy: 'LLM',
    placeCount: places.length,
    groups,
    sources,
    sourceSummary: {
      placeData: 'Overture Maps',
      placeCount: places.length,
      webEngine: 'tavily',
      webSourceCount: sources.length,
      reviewCount: places.reduce((n, p) => n + p.reviews.length, 0),
      reviewSites: ['blog.naver.com', 'tripadvisor.co.kr', 'tabelog.com'],
    },
    notices: [],
    dataNotice:
      '장소 데이터: Overture Maps Foundation (CDLA-Permissive-2.0 · Apache-2.0 · CC0), 릴리스 2026-11-19.0',
  };
}
