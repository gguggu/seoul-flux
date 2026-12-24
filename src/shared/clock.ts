import { DAY, type DayType } from "./signal.ts";

const OFFSET = 9 * 3600;

/** 2027년까지의 법정·대체공휴일. 매년 갱신해야 한다. 목록 밖의 공휴일은 평일로 계산된다. */
const HOLIDAYS = new Set([
  "2026-12-25",
  "2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-01", "2027-05-03",
  "2027-05-05", "2027-05-13", "2027-06-06", "2027-07-17", "2027-07-19", "2027-08-15", "2027-08-16",
  "2027-09-14", "2027-09-15", "2027-09-16", "2027-10-03", "2027-10-04", "2027-10-09", "2027-10-11", "2027-12-25", "2027-12-27",
]);

export function dayTypeOf(date: string): DayType {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || HOLIDAYS.has(date)) return "sun";
  return weekday === 6 ? "sat" : "weekday";
}

export function seoulTime(epochMs: number): { date: string; second: number; dayType: DayType } {
  const local = Math.floor(epochMs / 1000) + OFFSET;
  const second = ((local % DAY) + DAY) % DAY;
  const date = new Date((local - second) * 1000).toISOString().slice(0, 10);
  return { date, second, dayType: dayTypeOf(date) };
}

/** 서울 날짜와 초를 epoch로 되돌린다. */
export const epochOf = (date: string, second: number) => Date.parse(`${date}T00:00:00Z`) + (second - OFFSET) * 1000;
