import { expect, it } from "vitest";
import { Flow, HEADWAY, SPEED } from "./flow.ts";
import type { Leg } from "./network.ts";

const leg = (length: number, next: number): Leg => ({ start: 0, points: new Float64Array([127, 37.5, 127.01, 37.5]), distances: new Float64Array([0, length]), length, stopLine: length - 20, next });
const run = (f: Flow, states: number[], seconds: number) => { for (let i = 0; i < seconds; i++) f.step(Uint8Array.from(states)); };
const furthest = (f: Flow) => Math.max(0, ...f.run.subarray(0, f.count));

it("녹색 정지선에서 출발해 시속 50km로 달린다", () => {
  const f = new Flow([leg(200, 1), leg(1000, -1)]);
  run(f, [1, 3], 1);
  expect(f.count).toBe(1);
  run(f, [1, 3], 10);
  expect(furthest(f)).toBeCloseTo(SPEED * 10, 3);
  expect(SPEED * 3.6).toBeCloseTo(50, 5);
});

it("다음 신호가 녹색이면 계속 가고, 적색이면 정지선에서 사라진다", () => {
  const legs = [leg(200, 1), leg(200, 2), leg(2000, -1)];
  const open = new Flow(legs), closed = new Flow(legs);
  run(open, [1, 1, 3], 40);
  run(closed, [1, 3, 3], 40);
  expect(furthest(open)).toBeGreaterThan(500);
  expect(furthest(closed)).toBeLessThanOrEqual(200);
});

it("적색이나 모르는 신호에서는 출발하지 않는다", () => {
  const f = new Flow([leg(200, 1), leg(200, -1)]);
  run(f, [3, 0], 30);
  expect(f.count).toBe(0);
});

it("지나가는 빛이 있으면 같은 자리에서 겹쳐 출발하지 않는다", () => {
  const f = new Flow([leg(200, 1), leg(3000, -1)]);
  run(f, [1, 3], HEADWAY * 5);
  expect(f.count).toBe(5);
});

it("순환 도로에서도 개수가 끝없이 늘지 않는다", () => {
  const f = new Flow([leg(200, 1), leg(200, 0)]);
  run(f, [1, 1], 2000);
  const settled = f.count;
  run(f, [1, 1], 2000);
  expect(f.count).toBeLessThanOrEqual(settled + 2);
});

it("한 번에 여러 초를 건너뛰어도 달린 거리가 같고, 적색에서 멈춘다", () => {
  const f = new Flow([leg(200, 1), leg(3000, -1)]);
  f.step(Uint8Array.of(1, 3));
  f.step(Uint8Array.of(3, 3), 8);
  expect(furthest(f)).toBeCloseTo(SPEED * 8, 3);
  const g = new Flow([leg(200, 1), leg(100, 0)]);
  g.step(Uint8Array.of(1, 3));
  g.step(Uint8Array.of(3, 3), 8);
  expect(g.count).toBe(0);
});
