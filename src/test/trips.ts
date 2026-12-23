import type { TripDocuments, TripMail } from '@/shared/api/tripDocuments';
import type { TripDetail } from '@/shared/api/trips';

/** 내 여행 한 건 (7번, 도쿄 3박 4일). 바꿀 칸만 준다 */
export function tripDetail(
  changes: {
    [K in 'summary' | 'flight' | 'stay' | 'places' | 'payment']?: Partial<TripDetail[K]>;
  } & Partial<Pick<TripDetail, 'cancellable' | 'cancellation'>> = {},
): TripDetail {
  return {
    summary: {
      tripId: 7,
      orderNo: 'TP-20261222-0007',
      title: '도쿄 3박 4일',
      status: 'CONFIRMED',
      phase: 'UPCOMING',
      daysUntilDeparture: 19,
      destinationName: '도쿄',
      startDate: '2027-01-10',
      endDate: '2027-01-13',
      nights: 3,
      travelerCount: 2,
      airlineName: '대한항공',
      hotelName: '우에노 스테이 인',
      totalAmount: 909_000,
      currency: 'KRW',
      ...changes.summary,
    },
    flight: {
      airlineName: '대한항공',
      cabinClass: 'ECONOMY',
      bookingNo: 'MRA-000417',
      outbound: {
        flightNo: 'KE 703',
        origin: 'ICN',
        originName: '인천',
        destination: 'NRT',
        destinationName: '나리타',
        departingAt: '2027-01-10T09:05:00',
        arrivingAt: '2027-01-10T11:30:00',
        durationMinutes: 145,
        stops: 0,
      },
      inbound: {
        flightNo: 'KE 704',
        origin: 'NRT',
        originName: '나리타',
        destination: 'ICN',
        destinationName: '인천',
        departingAt: '2027-01-13T18:20:00',
        arrivingAt: '2027-01-13T21:05:00',
        durationMinutes: 165,
        stops: 0,
      },
      ...changes.flight,
    },
    stay: {
      hotelName: '우에노 스테이 인',
      roomType: '스탠다드 더블',
      address: '도쿄도 다이토구 히가시우에노 3-18-1',
      latitude: 35.7126,
      longitude: 139.7792,
      breakfastIncluded: false,
      checkIn: '2027-01-10',
      checkOut: '2027-01-13',
      nights: 3,
      bookingNo: 'MRB-000417',
      ...changes.stay,
    },
    schedule: [
      { date: '2027-01-10', endDate: '2027-01-10', items: ['OUTBOUND_FLIGHT', 'CHECK_IN'] },
      { date: '2027-01-11', endDate: '2027-01-12', items: ['FREE'] },
      { date: '2027-01-13', endDate: '2027-01-13', items: ['CHECK_OUT', 'INBOUND_FLIGHT'] },
    ],
    places: { searchId: 5, versionNo: 2, count: 9, ...changes.places },
    payment: {
      totalAmount: 909_000,
      currency: 'KRW',
      items: [
        { category: 'FLIGHT', title: '대한항공 KE 703 · KE 704 (2명)', amount: 596_400 },
        { category: 'STAY', title: '우에노 스테이 인 3박 · 스탠다드 더블', amount: 312_600 },
      ],
      cardCompany: '목업카드',
      cardLast4: '4821',
      paidAt: '2026-12-22T01:32:10Z',
      ...changes.payment,
    },
    cancellable: changes.cancellable ?? false,
    cancellation: changes.cancellation ?? null,
  };
}

/** 발송 서비스가 받은 메일. 한국 시간으로 2026.12.22 10:32 에 보냈다 */
export const SENT_MAIL: TripMail = {
  status: 'SENT',
  requestedAt: '2026-12-22T01:32:15Z',
  sentAt: '2026-12-22T01:32:20Z',
};

/** 여행의 문서함 (문서 세 건) */
export function tripDocuments(
  mail: TripMail | null = SENT_MAIL,
  orderNo = 'TP-20261222-0007',
): Omit<TripDocuments, 'held'> {
  return {
    documents: [
      { type: 'RECEIPT', title: '결제 영수증', fileName: `trupass-${orderNo}-receipt.pdf` },
      { type: 'FLIGHT', title: '항공 예약 확정서', fileName: `trupass-${orderNo}-flight.pdf` },
      { type: 'STAY', title: '숙소 예약 확정서', fileName: `trupass-${orderNo}-stay.pdf` },
    ],
    mail,
  };
}
