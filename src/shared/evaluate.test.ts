import { expect, it } from "vitest";
import { planAt, stateAt } from "./evaluate.ts";
import type { Schedule } from "./signal.ts";

const s: Schedule = {
  plans: [
    { cycle: 100, moves: [[0, [[0, 1], [50, 2], [53, 3]]], [21, [[0, 3]]]] },
    { cycle: 60, moves: [[0, [[0, 3], [30, 1]]]] },
  ],
  segments: [[0, 0], [10, 1], [20, -1]],
};

it("주기 안의 위치로 상태를 정한다", () => {
  expect([0, 49, 50, 53, 99, 100].map((t) => stateAt(s, t)[0])).toEqual([1, 1, 2, 3, 3, 1]);
  expect(stateAt(s, 0)[21]).toBe(3);
  expect(stateAt(s, 0)[1]).toBe(0);
});

it("계획이 바뀌는 분부터 다른 표를 쓴다", () => {
  expect(planAt(s, 599)).toBe(0);
  expect(planAt(s, 600)).toBe(1);
  expect(stateAt(s, 600)[0]).toBe(3);
  expect(stateAt(s, 600)[21]).toBe(0);
});

it("모르는 시간대와 모델에 없는 교차로는 전부 모름이다", () => {
  expect([...stateAt(s, 1200)].every((x) => x === 0)).toBe(true);
  expect([...stateAt(undefined, 0)]).toEqual(Array(24).fill(0));
});
