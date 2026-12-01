import { mockDb } from '@/mocks/db';
import { placeRecommendationFor } from '@/mocks/fixtures/places';
import { combinationOf } from '@/mocks/fixtures/search';
import type { PlaceRecommendation } from '@/shared/api/queries/places';
import { actsViewOf, isGoogleMapsUrl, placesViewOf, safeUrl, sourcesViewOf } from './placeView';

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
