import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { HotelMap, type HotelMapProps } from './HotelMap';

// Google 지도는 부르지 않는다. 지도 객체는 가운데 · 확대 · 범위 맞추기만 기록한다
const maps = vi.hoisted(() => ({
  map: { setCenter: vi.fn(), setZoom: vi.fn(), fitBounds: vi.fn() },
}));
vi.mock('@vis.gl/react-google-maps', () => ({
  APIProvider: ({ children }: { children: ReactNode }) => children,
  Map: ({ children }: { children: ReactNode }) => children,
  AdvancedMarker: ({ children }: { children: ReactNode }) => children,
  AdvancedMarkerAnchorPoint: { CENTER: 'CENTER' },
  APILoadingStatus: { LOADED: 'LOADED', FAILED: 'FAILED', AUTH_FAILURE: 'AUTH_FAILURE' },
  useApiLoadingStatus: () => 'LOADED',
  useMap: () => maps.map,
  useMapsLibrary: () => null,
}));

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-maps-key');
  for (const fn of Object.values(maps.map)) fn.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const hotel = (lat: number, lng: number): HotelMapProps['hotel'] => ({
  name: '우에노 스테이 인',
  address: null,
  lat,
  lng,
});

describe('숙소 지도 (HotelMap)', () => {
  it('숙소만 있으면 숙소를 가운데에 두고, 숙소 좌표가 바뀌면 가운데도 옮긴다', () => {
    const { rerender } = render(<HotelMap hotel={hotel(35.7126, 139.7792)} places={[]} />);
    expect(maps.map.setCenter).toHaveBeenLastCalledWith({ lat: 35.7126, lng: 139.7792 });
    expect(maps.map.setZoom).toHaveBeenLastCalledWith(15);

    rerender(<HotelMap hotel={hotel(35.7281, 139.7708)} places={[]} />);
    expect(maps.map.setCenter).toHaveBeenLastCalledWith({ lat: 35.7281, lng: 139.7708 });
    expect(maps.map.fitBounds).not.toHaveBeenCalled();
  });

  it('추천 장소가 있으면 숙소와 장소가 모두 보이게 범위를 맞춘다', () => {
    render(
      <HotelMap
        hotel={hotel(35.7126, 139.7792)}
        places={[{ no: 1, name: '국립서양미술관', lat: 35.7155, lng: 139.7757 }]}
      />,
    );
    expect(maps.map.fitBounds).toHaveBeenCalledWith(
      { north: 35.7155, south: 35.7126, east: 139.7792, west: 139.7757 },
      48,
    );
    expect(maps.map.setCenter).not.toHaveBeenCalled();
  });
});
