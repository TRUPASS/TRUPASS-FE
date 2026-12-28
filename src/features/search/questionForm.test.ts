import type { SearchQuestion } from '@/shared/api/queries/searches';
import { answerBody, answerProblems, firstAnswers } from './questionForm';

const TODAY = '2026-12-28';
const EMPTY = { city: '', departure: '', returning: '', travelers: '' };
const date = (label: string, departureDate: string, returnDate: string) => ({
  label,
  departureDate,
  returnDate,
});
const CITY: SearchQuestion = { kind: 'DESTINATION', text: '어느 도시로?', choices: [] };
const DATES: SearchQuestion = {
  kind: 'DATES',
  text: '언제?',
  choices: [
    date('이번 주말', '2027-01-01', '2027-01-03'),
    date('다음 주말', '2027-01-08', '2027-01-10'),
  ],
};
const NIGHTS: SearchQuestion = {
  kind: 'DATES',
  text: '며칠 동안 여행하세요?',
  choices: [
    date('1박 2일', '2027-02-05', '2027-02-06'),
    date('2박 3일', '2027-02-05', '2027-02-07'),
  ],
};
const PEOPLE: SearchQuestion = { kind: 'TRAVELERS', text: '몇 명이?', choices: [] };

describe('되묻기 질문의 답', () => {
  it('며칠인지만 물으면(가는 날이 모두 같으면) 가는 날을 채워 둔다', () => {
    expect(firstAnswers([NIGHTS]).departure).toBe('2027-02-05');
    expect(firstAnswers([DATES])).toEqual(EMPTY);
    expect(firstAnswers([CITY])).toEqual(EMPTY);
  });

  it('도시와 가는 날은 물었으면 꼭 답해야 하고, 오는 날과 인원은 비워도 된다', () => {
    expect(Object.keys(answerProblems([CITY, DATES, PEOPLE], EMPTY, TODAY))).toEqual([
      'DESTINATION',
      'DATES',
    ]);
    expect(answerProblems([PEOPLE], EMPTY, TODAY)).toEqual({});
  });

  it('지난 날, 가는 날보다 늦지 않은 오는 날, 1–9명이 아닌 인원은 막는다', () => {
    const dates = (departure: string, returning = '') =>
      answerProblems([DATES], { ...EMPTY, departure, returning }, TODAY).DATES;
    expect(dates(TODAY)).toBeUndefined();
    expect(dates('2026-12-27')).toBeDefined();
    expect(dates('2027-01-01', '2027-01-01')).toBeDefined();
    const people = (travelers: string) =>
      answerProblems([PEOPLE], { ...EMPTY, travelers }, TODAY).TRAVELERS;
    expect(['1', '9'].map(people)).toEqual([undefined, undefined]);
    for (const n of ['0', '10', '1.5']) expect(people(n)).toBeDefined();
  });

  it('물은 것 가운데 적은 값만 보낸다', () => {
    const all = { city: 'TYO', departure: '2027-02-05', returning: '2027-02-07', travelers: '2' };
    expect(answerBody([CITY, DATES, PEOPLE], all)).toEqual({
      destinationCityCode: 'TYO',
      departureDate: '2027-02-05',
      returnDate: '2027-02-07',
      travelers: 2,
    });
    expect(answerBody([CITY], all)).toEqual({ destinationCityCode: 'TYO' });
    expect(answerBody([DATES, PEOPLE], { ...all, returning: '', travelers: '' })).toEqual({
      departureDate: '2027-02-05',
    });
  });
});
