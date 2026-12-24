import { expect, it } from "vitest";
import { dayTypeOf, seoulTime } from "./clock.ts";

const at = (iso: string) => seoulTime(Date.parse(iso));

it("서울 자정에 날짜, 초, 요일 유형이 함께 바뀐다", () => {
  expect(at("2026-12-24T14:59:59Z")).toEqual({ date: "2026-12-24", second: 86399, dayType: "weekday" });
  expect(at("2026-12-24T15:00:00Z")).toEqual({ date: "2026-12-25", second: 0, dayType: "sun" });
});

it("브라우저 시간대와 무관하다", () => {
  const before = process.env.TZ;
  process.env.TZ = "America/New_York";
  expect(at("2026-12-22T00:06:00+09:00")).toEqual({ date: "2026-12-22", second: 360, dayType: "weekday" });
  process.env.TZ = before;
});

it("토요일, 일요일, 대체공휴일을 구분한다", () => {
  expect(["2026-12-26", "2026-12-27", "2027-02-09", "2027-02-10"].map(dayTypeOf)).toEqual(["sat", "sun", "sun", "weekday"]);
});
