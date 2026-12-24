import { expect, it } from "vitest";
import type { Approach } from "./field.ts";
import { buildLegs, chain } from "./network.ts";

const M = 111_320, E = M * Math.cos((37.55 * Math.PI) / 180);
const at = (x: number, y: number): [number, number] => [127 + x / E, 37.55 + y / M];
// 동서로 300m 간격인 교차로 1, 2, 3. 접근로는 정지선(20m)에서 바깥(120m)으로 뻗는다
const centers = new Map([[1, at(0, 0)], [2, at(300, 0)], [3, at(600, 0)]]);
const west = (id: number, x: number): Approach => ({ id, direction: 3, path: [at(x - 20, -5), at(x - 120, -5)] });
const north = (id: number, x: number): Approach => ({ id, direction: 0, path: [at(x - 5, 20), at(x - 5, 120)] });

it("같은 방향으로 직진하면 만나는 다음 접근로를 잇는다", () => {
  const legs = buildLegs([west(1, 0), west(2, 300), west(3, 600), north(2, 300)], centers);
  expect(legs.map((l) => l.next)).toEqual([1, 2, -1, -1]);
  // 앞 교차로 중심에서 이 교차로 중심까지, 정지선은 20m 앞
  expect(legs[1].length).toBeGreaterThan(298);
  expect(legs[1].length).toBeLessThan(306);
  expect(legs[1].length - legs[1].stopLine).toBeGreaterThan(19);
  expect(legs[1].length - legs[1].stopLine).toBeLessThan(22);
});

it("앞 교차로가 없으면 접근로 끝에서 시작한다", () => {
  const [leg] = buildLegs([west(1, 0)], centers);
  expect(leg.next).toBe(-1);
  expect(leg.length).toBeCloseTo(120.6, 0);
});

it("앞 교차로보다 길게 기록된 접근로는 앞 교차로에서 자른다", () => {
  const long: Approach = { id: 3, direction: 3, path: [at(580, -5), at(100, -5)] };
  const legs = buildLegs([west(2, 300), long], centers);
  expect(legs[0].next).toBe(1);
  expect(legs[1].length).toBeLessThan(306);
});

it("같은 방향 접근로가 없는 교차로는 건너뛰고 이어진다", () => {
  const between = new Map([...centers, [9, at(150, 10)] as const]);
  const legs = buildLegs([west(1, 0), west(2, 300), north(9, 150)], between);
  expect(legs[0].next).toBe(1);
  expect(legs[1].length).toBeGreaterThan(298);
});

it("도로 기록 끝의 1m짜리 점에 방향이 휘둘리지 않는다", () => {
  const hooked: Approach = { id: 2, direction: 3, path: [at(280, -5), at(180, -5), at(180, -6)] };
  expect(buildLegs([west(1, 0), hooked], centers)[0].next).toBe(1);
});

it("기록이 앞 교차로 바로 앞에서 끝나도 놓치지 않는다", () => {
  const nearly: Approach = { id: 2, direction: 3, path: [at(280, 0), at(100, 0), at(-2, -4)] };
  expect(buildLegs([west(1, 0), nearly], centers)[0].next).toBe(1);
});

it("이어진 길을 따라 누적 거리가 늘고, 순환 도로에서도 끝난다", () => {
  const legs = buildLegs([west(1, 0), west(2, 300), west(3, 600)], centers);
  expect(legs[0].start).toBe(0);
  expect(legs[1].start).toBeCloseTo(legs[0].length, 5);
  expect(legs[2].start).toBeCloseTo(legs[0].length + legs[1].length, 5);
  const ring = [{ length: 10, next: 1, start: 0 }, { length: 20, next: 0, start: 0 }];
  chain(ring);
  expect(ring.map((l) => l.start)).toEqual([0, 10]);
});
