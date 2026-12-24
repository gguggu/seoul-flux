import { expect, it } from "vitest";
import { LivePoller, visibleDistricts } from "./live.ts";

it("화면에 보이는 교차로가 많은 구만 고른다", () => {
  const centers = new Map<number, [number, number]>([[1, [127, 37.5]], [2, [127, 37.5]], [3, [126.8, 37.5]]]);
  const districts = { 11010: [3], 11020: [1, 2] };
  expect(visibleDistricts(districts, centers, (lon) => lon > 126.9)).toEqual(["11020"]);
  expect(visibleDistricts(districts, centers, () => true)).toEqual(["11020", "11010"]);
  expect(visibleDistricts(districts, centers, () => false)).toEqual([]);
});

it("서버 시각과의 차이를 재고 실측을 모은다. 실패해도 멈추지 않는다", async () => {
  const replies = [
    async () => Response.json({ now: 70_000, readings: [{ id: 1, at: 66_000, moves: [[0, 1, 90_000]] }] }),
    async () => { throw new Error("offline"); },
  ];
  const p = new LivePoller(() => replies.shift()!(), () => 10_000);
  await p.poll(["11010"]);
  expect(p.offset).toBe(60_000);
  expect(p.readings.get(1)?.at).toBe(66_000);
  await p.poll(["11010"]);
  expect(p.readings.size).toBe(1);
});
