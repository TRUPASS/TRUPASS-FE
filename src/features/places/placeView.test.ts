import { mockDb } from '@/mocks/db';
import { placeRecommendationFor } from '@/mocks/fixtures/places';
import { combinationOf } from '@/mocks/fixtures/search';
import type { PlaceRecommendation, RecommendedPlace } from '@/shared/api/queries/places';
import {
  actsViewOf,
  isGoogleMapsUrl,
  placePhotosOf,
  placesViewOf,
  safeUrl,
  samplePlaces,
  sampleActs,
  siteBrand,
  sourcesViewOf,
} from './placeView';

const BAD = 'javascript:alert(1)';

/** 목의 기본 추천 (우에노 스테이 인 기준) */
function recommendation(): PlaceRecommendation {
  const now = Date.now();
  const search = mockDb.createSearch({
    userId: 1,
    flightSentence: '12월 18일 인천에서 도쿄, 아침 출발. 성인 2명',
    staySentence: '미술관 근처 조용한 호텔 3박, 160만원 이내',
    experienceSentence: '미술관과 건축물 탐방',
    startedAt: now - 60_000,
  });
  return placeRecommendationFor(search, combinationOf(search, now)!, 1, [], now)!;
}

describe('바깥 주소 확인 (safeUrl)', () => {
  it('http · https 주소는 그대로 둔다', () => {
    expect(safeUrl('https://tabelog.com/rstLst/?sk=a')).toBe('https://tabelog.com/rstLst/?sk=a');
    expect(safeUrl('http://example.com/a')).toBe('http://example.com/a');
  });

  it('다른 스킴 · 깨진 주소 · 빈 값은 undefined', () => {
    for (const url of [
      BAD,
      ' JavaScript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      '//example.com/a',
      'not a url',
      '',
      null,
      undefined,
    ]) {
      expect(safeUrl(url)).toBeUndefined();
    }
  });
});

describe('API 추천의 링크 · 썸네일', () => {
  it('http · https 가 아닌 지도 · 웹사이트 · 후기 · 썸네일 · 출처 주소는 링크로 두지 않는다', () => {
    const r = recommendation();
    const [first] = r.groups;
    const place = first!.places[0]!;
    const review = place.reviews[0]!;
    first!.places[0] = {
      ...place,
      fit: place.fit ?? '요청과 맞는 곳',
      mapUrl: BAD,
      website: 'data:text/html,hi',
      reviews: [
        { ...review, url: BAD, thumbnailUrl: 'javascript:void(0)' },
        ...place.reviews.slice(1),
      ],
    };
    const sourceCount = r.sources.length;
    r.sources = [{ ...r.sources[0]!, url: BAD }, ...r.sources.slice(1)];

    const row = placesViewOf(r).groups[0]!.items[0]!;
    expect(row.links).toEqual([]);
    expect(row.reviews[0]).toMatchObject({ href: undefined, photo: null });

    const act = actsViewOf(r).find((a) => a.key === String(place.no))!;
    expect(act.links).toEqual([]);

    const links = sourcesViewOf(r).links!;
    expect(links).toHaveLength(sourceCount - 1);
    expect(links.every((l) => l.href.startsWith('https://'))).toBe(true);
  });

  it('https 주소는 그대로 링크로 둔다', () => {
    const r = recommendation();
    const place = r.groups[0]!.places[0]!;
    const row = placesViewOf(r).groups[0]!.items[0]!;
    expect(row.links[0]).toMatchObject({ brand: 'googlemaps', href: place.mapUrl });
    expect(row.reviews[0]?.href).toBe(place.reviews[0]?.url);
    expect(sourcesViewOf(r).links).toHaveLength(r.sources.length);
  });
});

describe('Google 지도 마크 (isGoogleMapsUrl)', () => {
  it('Google 지도 주소만 Google 지도로 본다', () => {
    for (const url of [
      'https://www.google.com/maps/search/?api=1&query=35.7154%2C139.7758',
      'https://google.com/maps/place/x',
      'https://maps.google.com/?q=ueno',
      'https://maps.app.goo.gl/abc',
      'https://goo.gl/maps/abc',
    ]) {
      expect(isGoogleMapsUrl(url)).toBe(true);
    }
    for (const url of [
      'http://www.google.com/maps/search/?api=1&query=a',
      'https://www.google.com/search?q=maps',
      'https://www.google.com/mapsx',
      'https://google.com.evil.example/maps',
      'https://evil.example/maps?google.com',
      'https://goo.gl/abc',
      BAD,
      null,
    ]) {
      expect(isGoogleMapsUrl(url)).toBe(false);
    }
  });

  it('지도 주소가 Google 지도가 아니면 마크 없는 일반 링크로 둔다. 후기도 Google 지도 마크를 붙이지 않는다', () => {
    const r = recommendation();
    const [first] = r.groups;
    const place = first!.places[0]!;
    const review = place.reviews[0]!;
    first!.places[0] = {
      ...place,
      fit: place.fit ?? '요청과 맞는 곳',
      mapUrl: 'https://maps.example.com/place/1',
      website: null,
      reviews: [{ ...review, url: 'https://www.google.com/search?q=a', siteName: 'google.com' }],
    };

    const row = placesViewOf(r).groups[0]!.items[0]!;
    expect(row.links).toEqual([{ label: '지도', href: 'https://maps.example.com/place/1' }]);
    expect(row.reviews[0]?.brand).toBeUndefined();
    expect(row.reviews[0]?.site).toBe('google.com');

    const act = actsViewOf(r).find((a) => a.key === String(place.no))!;
    expect(act.links[0]).toEqual({
      label: '지도에서 보기',
      href: 'https://maps.example.com/place/1',
    });
  });
});

describe('후기 사이트 마크 (siteBrand)', () => {
  it('호스트가 그 회사 도메인이거나 하위 도메인일 때만 마크를 붙인다', () => {
    expect(siteBrand('blog.naver.com')).toBe('naver');
    expect(siteBrand('m.blog.naver.com')).toBe('naver');
    expect(siteBrand('tripadvisor.co.kr')).toBe('tripadvisor');
    expect(siteBrand('www.tripadvisor.jp')).toBe('tripadvisor');
    expect(siteBrand('tabelog.com.')).toBe('tabelog');
    expect(siteBrand('www.booking.com')).toBe('bookingdotcom');
    expect(siteBrand('kr.trip.com')).toBe('tripdotcom');
    for (const name of [
      'naver.com.evil.example',
      'fakenaver.com',
      'tripadvisor-reviews.example',
      'mytrip.com',
      'booking.com.example',
      'naver 여행 블로그',
      '여행 naver.com',
      '',
      null,
    ]) {
      expect(siteBrand(name)).toBeUndefined();
    }
  });

  it('후기의 사이트 이름에 회사 이름이 들어 있기만 하면 마크를 붙이지 않고 받은 이름을 적는다', () => {
    const r = recommendation();
    const [first] = r.groups;
    const place = first!.places[0]!;
    const review = place.reviews[0]!;
    first!.places[0] = {
      ...place,
      reviews: [
        { ...review, url: 'https://naver.com.evil.example/post/1', siteName: 'naver 맛집 탐방' },
        { ...review, url: 'https://blog.naver.com/someone/1', siteName: '여행 기록' },
      ],
    };
    r.sourceSummary = {
      ...r.sourceSummary,
      reviewSites: ['naver 맛집 탐방', 'blog.naver.com', 'tripadvisor.co.kr'],
    };

    const [fake, real] = placesViewOf(r).groups[0]!.items[0]!.reviews;
    expect(fake).toMatchObject({ brand: undefined, site: 'naver 맛집 탐방' });
    expect(real?.brand).toBe('naver');
    expect(sourcesViewOf(r).rows[1]).toMatchObject({
      brands: ['naver', 'tripadvisor'],
      names: ['naver 맛집 탐방'],
    });
  });

  it('링크가 있으면 사이트 이름이 아니라 링크의 호스트로 마크를 고른다. 링크가 없을 때만 이름을 본다', () => {
    const r = recommendation();
    const [first] = r.groups;
    const place = first!.places[0]!;
    const review = place.reviews[0]!;
    first!.places[0] = {
      ...place,
      reviews: [
        { ...review, url: 'https://reviews.example/post/1', siteName: 'blog.naver.com' },
        { ...review, url: 'https://www.tripadvisor.co.kr/Review-1', siteName: 'tabelog.com' },
        { ...review, url: '', siteName: 'tabelog.com' },
        { ...review, url: 'javascript:alert(1)', siteName: 'tabelog.com' },
      ],
    };

    const [elsewhere, host, nameOnly, unsafe] = placesViewOf(r).groups[0]!.items[0]!.reviews;
    // 마크는 붙이지 않고 받은 이름은 그대로 적는다
    expect(elsewhere).toMatchObject({ brand: undefined, site: 'blog.naver.com' });
    expect(host?.brand).toBe('tripadvisor');
    expect(nameOnly?.brand).toBe('tabelog');
    // 쓸 수 없는 주소는 링크로 걸지 않으므로 링크가 없는 것과 같이 이름으로 고른다
    expect(unsafe).toMatchObject({ brand: 'tabelog', href: undefined });
  });
});

describe('장소 사진 후보 (placePhotosOf)', () => {
  const PHOTO = 'https://img.example/photo.jpg';
  const THUMB = 'https://search.pstatic.example/thumb.jpg';
  const REVIEW = 'https://blog.example/rv.jpg';

  /** 첫 장소에 사진 값과 후기 썸네일을 넣는다 */
  function withPhotos(
    photo: Partial<Pick<RecommendedPlace, 'photoUrl' | 'photoThumbnailUrl' | 'photoPageUrl'>>,
    thumbs: (string | null)[],
  ) {
    const r = recommendation();
    const [first] = r.groups;
    const place = first!.places[0]!;
    const review = place.reviews[0]!;
    // 목이 채운 사진 값은 지우고 받은 값만 넣는다
    const base: RecommendedPlace = { ...place };
    delete base.photoUrl;
    delete base.photoThumbnailUrl;
    delete base.photoPageUrl;
    first!.places[0] = {
      ...base,
      fit: place.fit ?? '요청과 맞는 곳',
      ...photo,
      reviews: thumbs.map((t, i) => ({
        ...review,
        url: `https://blog.example/${i}`,
        thumbnailUrl: t,
      })),
    };
    return { r, place: first!.places[0] };
  }

  it('대표 사진 → 썸네일 → 후기 썸네일 순서로 둔다', () => {
    const { r, place } = withPhotos({ photoUrl: PHOTO, photoThumbnailUrl: THUMB }, [REVIEW]);
    expect(placePhotosOf(place)).toEqual([PHOTO, THUMB, REVIEW]);
    expect(placesViewOf(r).groups[0]!.items[0]!.photo).toEqual([PHOTO, THUMB, REVIEW]);
    expect(actsViewOf(r).find((a) => a.key === String(place.no))!.photo).toEqual([
      PHOTO,
      THUMB,
      REVIEW,
    ]);
  });

  it('후기 썸네일은 쓸 수 있는 것을 순서대로 모두 둔다', () => {
    const { place } = withPhotos({ photoUrl: null, photoThumbnailUrl: null }, [
      null,
      BAD,
      REVIEW,
      'https://blog.example/other.jpg',
    ]);
    expect(placePhotosOf(place)).toEqual([REVIEW, 'https://blog.example/other.jpg']);
  });

  it('http · https 가 아니거나 깨진 주소는 빼고, 같은 주소는 한 번만 둔다', () => {
    const { place } = withPhotos({ photoUrl: BAD, photoThumbnailUrl: THUMB }, [THUMB]);
    expect(placePhotosOf(place)).toEqual([THUMB]);
    const { place: broken } = withPhotos(
      { photoUrl: 'not a url', photoThumbnailUrl: 'data:image/png;base64,AA' },
      [],
    );
    expect(placePhotosOf(broken)).toEqual([]);
  });

  it('사진 값이 없거나(옛 응답) null 이고 후기 썸네일도 없으면 빈 목록이다', () => {
    const { place } = withPhotos({}, [null]);
    expect(place.photoUrl).toBeUndefined();
    expect(placePhotosOf(place)).toEqual([]);
    const { place: nulls } = withPhotos(
      { photoUrl: null, photoThumbnailUrl: null, photoPageUrl: null },
      [],
    );
    expect(placePhotosOf(nulls)).toEqual([]);
  });

  it('목 추천은 사진이 있는 곳과 없는 곳이 섞여 있다', () => {
    const items = placesViewOf(recommendation()).groups.flatMap((g) => g.items);
    expect(items.some((p) => p.photo.length > 0)).toBe(true);
    expect(items.some((p) => p.photo.length === 0)).toBe(true);
  });

  it('시안 자료는 장소와 활동마다 사진 한 장을 둔다', () => {
    for (const p of samplePlaces().groups.flatMap((g) => g.items)) expect(p.photo).toHaveLength(1);
    for (const a of sampleActs()) expect(a.photo).toHaveLength(1);
  });
});
