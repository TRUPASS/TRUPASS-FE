import { useEffect, useState } from 'react';
import {
  AdvancedMarker,
  AdvancedMarkerAnchorPoint,
  APILoadingStatus,
  APIProvider,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { reduceMotion } from '@/shared/lib/capture';
import { mapsEnv } from '@/shared/lib/env';
import { Icon } from '@/shared/ui/Icon';
import { OutLink } from './OutLink';
import { hotelMapUrl, mapsSearchUrl, placeRowId } from './placeView';

interface LatLng {
  lat: number;
  lng: number;
}

/** Place.searchByText 가 돌려주는 장소에서 쓰는 부분 (google.maps 타입을 앱 설정에 넣지 않아 여기서 적는다) */
interface FoundPlace {
  location?: { lat(): number; lng(): number } | null;
}

export interface HotelMapProps {
  /** 숙소. 좌표가 없으면 이름과 도시로 찾아 본다 */
  hotel: { name: string; address?: string | null; lat: number | null; lng: number | null };
  /** 숙소가 있는 도시 (이름으로 찾을 때 함께 쓴다). undefined 는 아직 불러오는 중, null 은 모른다 */
  city?: string | null;
  /** 번호를 붙여 표시할 추천 장소 */
  places: { no: number; name: string; lat: number; lng: number }[];
}

/** 지도를 그리지 못할 때: 같은 크기의 자리에 숙소 이름 · 주소와 Google 지도 링크를 둔다 */
function MapPlaceholder({
  hotel,
  href,
  text,
}: {
  hotel: HotelMapProps['hotel'];
  href: string;
  text: string;
}) {
  return (
    <div className="map map-ph">
      <span className="lg-h ph-pin" aria-hidden="true">
        <Icon name="hotel" size={16} />
      </span>
      <span className="t-md w6">{hotel.name}</span>
      {hotel.address && <span className="t-sm c2">{hotel.address}</span>}
      <span className="t-xs c3">{text}</span>
      <OutLink brand="googlemaps" href={href}>
        Google 지도에서 보기
      </OutLink>
    </div>
  );
}

interface Bounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

/** 숙소만 있을 때의 확대 단계 (지도를 처음 그릴 때와 같다) */
const HOTEL_ZOOM = 15;

/**
 * 숙소와 추천 장소가 모두 보이게 지도 범위를 맞춘다. 숙소만 있으면 숙소를 가운데에 두고 기본 확대로 둔다.
 * defaultCenter 는 처음 그릴 때만 쓰이므로, 숙소 좌표가 바뀌면 여기서 가운데를 옮긴다.
 */
function FitBounds({ north, south, east, west }: Bounds) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    if (north === south && east === west) {
      map.setCenter({ lat: north, lng: east });
      map.setZoom(HOTEL_ZOOM);
      return;
    }
    map.fitBounds({ north, south, east, west }, 48);
  }, [map, north, south, east, west]);
  return null;
}

function boundsOf(points: LatLng[]): Bounds {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  return {
    north: Math.max(...lats),
    south: Math.min(...lats),
    east: Math.max(...lngs),
    west: Math.min(...lngs),
  };
}

/** 이름표를 보이는 번호 마커의 순서. 다른 번호 마커와 숙소 마커(1000)보다 위에 둔다 */
const RAISED_Z = 1001;

/** 목록에서 같은 번호의 장소 줄로 옮기고 초점을 둔다. 그 번호의 줄이 없으면 아무 일도 하지 않는다 */
function toPlaceRow(no: number) {
  const row = document.getElementById(placeRowId(no));
  if (!row) return;
  // 화면 가운데에 두어 아래에 붙어 있는 수정 요청 독에 가리지 않게 한다. 움직임을 줄이도록 설정했으면 바로 옮긴다
  row.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'center' });
  // 줄은 평소에 초점을 받지 않는다(그냥 눌러서는 테두리가 생기지 않는다). 옮겨 올 때만 받게 하고, 초점이 떠나면 되돌린다
  row.tabIndex = -1;
  row.addEventListener('blur', () => row.removeAttribute('tabindex'), { once: true });
  row.focus({ preventScroll: true });
}

/**
 * 번호 마커 한 개. 마우스를 올리거나 키보드 초점이 오면 장소 이름표를 보이고 다른 마커 위로 올린다.
 * 누르면(키보드로 누를 때 포함) 목록의 같은 번호 줄로 간다
 */
function Spot({ place: p }: { place: HotelMapProps['places'][number] }) {
  const [marker, setMarker] = useState<HTMLElement | null>(null);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  // AdvancedMarker 는 초점 이벤트를 props 로 받지 않는다. 마커 요소에 직접 건다
  useEffect(() => {
    if (!marker) return;
    const on = () => setFocus(true);
    const off = () => setFocus(false);
    marker.addEventListener('focusin', on);
    marker.addEventListener('focusout', off);
    return () => {
      marker.removeEventListener('focusin', on);
      marker.removeEventListener('focusout', off);
    };
  }, [marker]);
  const open = hover || focus;
  return (
    <AdvancedMarker
      ref={setMarker}
      position={{ lat: p.lat, lng: p.lng }}
      title={`${p.no}. ${p.name}`}
      anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
      zIndex={open ? RAISED_Z : undefined}
      onClick={() => {
        // 터치에서는 누른 뒤에도 올려 둔 상태가 남는다. 이름표를 거두고 목록으로 간다
        setHover(false);
        toPlaceRow(p.no);
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <span className="pin am">
        {p.no}
        {open && <span className="pin-l up">{p.name}</span>}
      </span>
    </AdvancedMarker>
  );
}

/** 지도: 숙소(아이콘과 이름표)와 추천 장소(번호) */
function Spots({
  at,
  name,
  places,
}: {
  at: LatLng;
  name: string;
  places: HotelMapProps['places'];
}) {
  const { mapId } = mapsEnv();
  return (
    <div className="map gmap">
      <GoogleMap
        className="gm"
        mapId={mapId}
        defaultCenter={at}
        defaultZoom={HOTEL_ZOOM}
        gestureHandling="cooperative"
        mapTypeControl={false}
        streetViewControl={false}
        fullscreenControl={false}
        clickableIcons={false}
      >
        {places.map((p) => (
          <Spot key={p.no} place={p} />
        ))}
        <AdvancedMarker
          position={at}
          title={name}
          anchorPoint={AdvancedMarkerAnchorPoint.CENTER}
          zIndex={1000}
        >
          <span className="pin h am">
            <Icon name="hotel" size={18} />
            <span className="pin-l">{name}</span>
          </span>
        </AdvancedMarker>
        <FitBounds {...boundsOf([at, ...places.map((p) => ({ lat: p.lat, lng: p.lng }))])} />
      </GoogleMap>
    </div>
  );
}

/** 숙소 좌표가 없을 때: 이름과 도시로 한 곳을 찾아 지도에 둔다. 못 찾으면 검색 링크를 둔 자리 */
function Locate(props: HotelMapProps) {
  const { hotel, city, places } = props;
  const lib = useMapsLibrary('places');
  const query = [hotel.name, city].filter(Boolean).join(' ');
  const [found, setFound] = useState<{ query: string; at: LatLng | null } | null>(null);

  useEffect(() => {
    // 도시를 아직 불러오는 중이면 기다린다. 이름만으로 찾으면 다른 도시의 같은 이름 숙소가 나올 수 있고, 찾기마다 요금이 든다
    if (!lib || city === undefined) return;
    let live = true;
    lib.Place.searchByText({ textQuery: query, fields: ['location'], maxResultCount: 1 })
      .then(({ places: [first] }: { places: FoundPlace[] }) => {
        const at = first?.location;
        if (live) setFound({ query, at: at ? { lat: at.lat(), lng: at.lng() } : null });
      })
      .catch(() => {
        if (live) setFound({ query, at: null });
      });
    return () => {
      live = false;
    };
  }, [lib, query, city]);

  const result = found?.query === query ? found : null;
  if (result?.at) return <Spots at={result.at} name={hotel.name} places={places} />;
  if (result) {
    return (
      <MapPlaceholder
        hotel={hotel}
        href={mapsSearchUrl(query)}
        text="숙소 위치를 찾지 못했습니다. Google 지도에서 이름으로 찾아 보세요."
      />
    );
  }
  return (
    <div className="map map-ph" aria-busy="true">
      <span className="t-sm c3" role="status">
        숙소 위치를 찾고 있습니다.
      </span>
    </div>
  );
}

/** 지도 스크립트를 불러온 뒤: 실패하면 자리 표시, 좌표가 있으면 지도, 없으면 이름으로 찾기 */
function MapBody(props: HotelMapProps) {
  const status = useApiLoadingStatus();
  const { hotel } = props;
  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <MapPlaceholder
        hotel={hotel}
        href={hotelMapUrl(props.hotel, props.city)}
        text="지도를 불러오지 못했습니다. Google 지도에서 위치를 확인해 주세요."
      />
    );
  }
  if (hotel.lat == null || hotel.lng == null) return <Locate {...props} />;
  return <Spots at={{ lat: hotel.lat, lng: hotel.lng }} name={hotel.name} places={props.places} />;
}

/**
 * 숙소 위치 지도 (Google 지도). 숙소는 아이콘과 이름표로, 추천 장소는 목록과 같은 번호로 표시한다.
 * 키(VITE_GOOGLE_MAPS_API_KEY)가 없으면 지도를 부르지 않고 숙소 이름 · 주소와 Google 지도 링크만 보여 준다.
 * Google 이 지도 안에 그리는 저작권 표시는 가리지 않는다.
 */
export function HotelMap(props: HotelMapProps) {
  const { apiKey } = mapsEnv();
  if (!apiKey) {
    return (
      <MapPlaceholder
        hotel={props.hotel}
        href={hotelMapUrl(props.hotel, props.city)}
        text="이 환경에는 지도 키가 없어 숙소 위치를 링크로 안내합니다."
      />
    );
  }
  return (
    <APIProvider apiKey={apiKey} language="ko" region="KR">
      <MapBody {...props} />
    </APIProvider>
  );
}
