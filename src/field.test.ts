import { expect, it } from "vitest";
import { SignalField } from "./field.ts";
import type { Model } from "./shared/signal.ts";

const model = {
  dayType: "weekday", trainedOn: [], testedOn: null, accuracy: {},
  schedules: { 1: { plans: [{ cycle: 100, moves: [[3, [[0, 1], [50, 3]]], [1, [[0, 3], [50, 1]]]] }], segments: [[0, 0]] } },
} satisfies Model;

it("접근로는 직진 신호로, 직진이 없으면 좌회전 신호로 칠한다", () => {
  const f = new SignalField([[1, "가", 37.5, 127], [2, "나", 37.5, 127.01]], [[1, 1, [10, 0, 100, 0]], [2, 0, [0, 10, 0, 100]], [1, 0, [0, 10, 0, 100]], [99, 0, [0, 0, 1, 1]]]);
  expect(f.approaches.map((a) => [a.id, a.direction])).toEqual([[1, 1], [1, 0], [2, 0]]);
  f.update(model, 0);
  expect([...f.states]).toEqual([1, 3, 0]); // 동쪽 직진 녹, 북쪽 좌회전 적, 모델에 없는 교차로는 모름
  f.update(model, 50);
  expect([...f.states]).toEqual([3, 1, 0]);
  expect([f.measured, f.predicted]).toEqual([[], 1]);
  expect(f.approaches[0].path[1][0]).toBeGreaterThan(127);
});

it("실측은 만료 전까지만, 받은 이동류에만 덮어쓴다", () => {
  const f = new SignalField([[1, "가", 37.5, 127]], [[1, 1, [10, 0, 100, 0]], [1, 0, [0, 10, 0, 100]]]);
  const readings = new Map([[1, { id: 1, at: 1000, moves: [[3, 3, 5000]] as [number, 3, number][] }]]);
  f.update(model, 0, readings, 4999);
  expect([...f.states]).toEqual([3, 3]); // 동쪽은 예측 녹색 대신 실측 적색, 북쪽은 예측 그대로
  expect([f.measured, f.predicted]).toEqual([[1], 0]);
  f.update(model, 0, readings, 5000);
  expect([...f.states]).toEqual([1, 3]);
  expect([f.measured, f.predicted]).toEqual([[], 1]);
});

it("흐름에는 직진 신호만 쓰고, 좌회전 신호로 대신하지 않는다", () => {
  const f = new SignalField([[1, "가", 37.5, 127]], [[1, 1, [10, 0, 100, 0]], [1, 0, [0, 10, 0, 100]]]);
  f.update(model, 50);
  expect([[...f.states], [...f.straight]]).toEqual([[3, 1], [3, 0]]);
  const out = new Uint8Array(2);
  f.fillStraight(out, model, 0, new Map(), 0);
  expect([...out]).toEqual([1, 0]);
});

it("실측을 받기 전 시각에는 적용하지 않는다", () => {
  const f = new SignalField([[1, "가", 37.5, 127]], [[1, 1, [10, 0, 100, 0]]]);
  const readings = new Map([[1, { id: 1, at: 1000, moves: [[3, 3, 5000]] as [number, 3, number][] }]]);
  f.update(model, 0, readings, 999);
  expect([[...f.states], f.measured]).toEqual([[1], []]);
});
