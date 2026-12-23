import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode, Ref } from 'react';
import { HotelMap, type HotelMapProps } from './HotelMap';
import { PlacesPanel } from './PlacesPanel';
import { placeRowId, type PlaceRowView, type PlacesView } from './placeView';

/** 테스트에서 마커가 받는 props (실제 AdvancedMarker 가 받는 것 가운데 쓰는 부분) */
interface MarkerProps {
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
  title?: string;
  zIndex?: number;
  onClick?: () => void;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

// Google 지도는 부르지 않는다. 지도 객체는 가운데 · 확대 · 범위 맞추기만 기록한다
const maps = vi.hoisted(() => ({
  map: { setCenter: vi.fn(), setZoom: vi.fn(), fitBounds: vi.fn() },
}));
vi.mock('@vis.gl/react-google-maps', () => ({
  APIProvider: ({ children }: { children: ReactNode }) => children,
  Map: ({ children }: { children: ReactNode }) => children,
  // 마커는 버튼으로 그려 올리기 · 초점 · 누르기를 받는다. 실제 마커처럼 ref 로 마커 요소를 넘긴다
  // 위치 · 기준점 같은 나머지 props 는 버튼에 넘기지 않는다
  AdvancedMarker: ({
    children,
    ref,
    title,
    zIndex,
    onClick,
    onMouseEnter,
    onMouseLeave,
  }: MarkerProps) => (
    <button
      ref={ref}
      title={title}
      data-z={zIndex}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {children}
    </button>
  ),
  AdvancedMarkerAnchorPoint: { CENTER: 'CENTER' },
  APILoadingStatus: { LOADED: 'LOADED', FAILED: 'FAILED', AUTH_FAILURE: 'AUTH_FAILURE' },
  useApiLoadingStatus: () => 'LOADED',
  useMap: () => maps.map,
  useMapsLibrary: () => null,
}));

// jsdom 에는 scrollIntoView 가 없다. 어느 줄을 어떻게 옮겼는지만 기록한다
const scrollIntoView = vi.fn();
Element.prototype.scrollIntoView = scrollIntoView;

beforeEach(() => {
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', 'test-maps-key');
  for (const fn of Object.values(maps.map)) fn.mockClear();
  scrollIntoView.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const hotel = (lat: number, lng: number): HotelMapProps['hotel'] => ({
  name: '우에노 스테이 인',
  address: null,
  lat,
  lng,
});

const SPOTS: HotelMapProps['places'] = [
  { no: 1, name: '국립서양미술관', lat: 35.7155, lng: 139.7757 },
  { no: 2, name: '도쿄도 미술관', lat: 35.7172, lng: 139.7729 },
];

const row = (no: number, name: string): PlaceRowView => ({
  no,
  name,
  walk: '도보 약 6분',
  dist: '450m',
  photo: [],
  links: [],
  reviews: [],
});
const LIST: PlacesView = {
  count: 2,
  groups: [{ key: 'fit', title: '요청사항과 맞는 곳', items: SPOTS.map((p) => row(p.no, p.name)) }],
  notes: [],
};

/** 움직임을 줄이도록 설정한 브라우저로 둔다 */
function reduceMotion() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' })),
  );
}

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

describe('지도 번호 마커 (HotelMap)', () => {
  it('마우스를 올리면 장소 이름표가 보이고 벗어나면 번호만 남는다', async () => {
    const user = userEvent.setup();
    render(<HotelMap hotel={hotel(35.7126, 139.7792)} places={SPOTS} />);
    const marker = screen.getByTitle('1. 국립서양미술관');
    expect(marker).toHaveTextContent(/^1$/);

    await user.hover(marker);
    expect(within(marker).getByText('국립서양미술관')).toHaveClass('pin-l', 'up');
    // 올려 둔 마커만 이름표가 있다
    expect(screen.getByTitle('2. 도쿄도 미술관')).toHaveTextContent(/^2$/);

    await user.unhover(marker);
    expect(marker).toHaveTextContent(/^1$/);
    expect(marker).toHaveAttribute('title', '1. 국립서양미술관');
  });

  it('올려 둔 마커는 숙소 마커와 다른 번호 마커보다 위에 둔다', async () => {
    const user = userEvent.setup();
    render(<HotelMap hotel={hotel(35.7126, 139.7792)} places={SPOTS} />);
    const marker = screen.getByTitle('1. 국립서양미술관');
    const stay = Number(screen.getByTitle('우에노 스테이 인').dataset.z);
    expect(marker).not.toHaveAttribute('data-z');

    await user.hover(marker);
    expect(Number(marker.dataset.z)).toBeGreaterThan(stay);
    expect(screen.getByTitle('2. 도쿄도 미술관')).not.toHaveAttribute('data-z');

    await user.unhover(marker);
    expect(marker).not.toHaveAttribute('data-z');
  });

  it('키보드 초점이 마커에 가도 이름표가 보이고, 초점이 떠나면 사라진다', async () => {
    const user = userEvent.setup();
    render(<HotelMap hotel={hotel(35.7126, 139.7792)} places={SPOTS} />);
    const first = screen.getByTitle('1. 국립서양미술관');
    const second = screen.getByTitle('2. 도쿄도 미술관');

    await user.tab();
    expect(first).toHaveFocus();
    expect(within(first).getByText('국립서양미술관')).toBeInTheDocument();

    await user.tab();
    expect(second).toHaveFocus();
    expect(first).toHaveTextContent(/^1$/);
    expect(within(second).getByText('도쿄도 미술관')).toBeInTheDocument();
  });

  it('마커를 누르면 목록에서 같은 번호의 장소 줄로 부드럽게 옮기고 그 줄에 초점을 둔다', async () => {
    const user = userEvent.setup();
    render(
      <>
        <HotelMap hotel={hotel(35.7126, 139.7792)} places={SPOTS} />
        <PlacesPanel data={LIST} />
      </>,
    );
    const marker = screen.getByTitle('2. 도쿄도 미술관');
    await user.click(marker);

    const target = document.getElementById(placeRowId(2));
    expect(target).toHaveClass('pc');
    expect(target).toHaveTextContent('도쿄도 미술관');
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(target);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
    expect(target).toHaveFocus();
    // 목록으로 간 뒤에는 이름표를 거둔다
    expect(marker).toHaveTextContent(/^2$/);
    // 초점이 떠나면 줄은 다시 초점을 받지 않는다 (그냥 눌러서는 테두리가 생기지 않는다)
    await user.click(document.body);
    expect(target).not.toHaveFocus();
    expect(target).not.toHaveAttribute('tabindex');
  });

  it('움직임을 줄이도록 설정했으면 부드러운 스크롤 없이 바로 옮긴다', async () => {
    reduceMotion();
    const user = userEvent.setup();
    render(
      <>
        <HotelMap hotel={hotel(35.7126, 139.7792)} places={SPOTS} />
        <PlacesPanel data={LIST} />
      </>,
    );
    await user.click(screen.getByTitle('1. 국립서양미술관'));

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' });
    expect(document.getElementById(placeRowId(1))).toHaveFocus();
  });

  it('목록에 그 번호의 줄이 없으면 아무 일도 하지 않는다', async () => {
    const user = userEvent.setup();
    render(<HotelMap hotel={hotel(35.7126, 139.7792)} places={SPOTS} />);
    const marker = screen.getByTitle('1. 국립서양미술관');
    await user.click(marker);

    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(marker).toHaveFocus();
  });
});
