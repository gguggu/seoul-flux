import { expect, it } from "vitest";
import { parseRow } from "./live.ts";

const at = 1797865560242;

it("상태와 만료 시각을 읽고, 잔여시간을 모르면 10초만 쓴다", () => {
  const r = parseRow({
    itstId: "1850", trsmUtcTime: at,
    ntStsgStatNm: "protected-Movement-Allowed", ntStsgRmdrCs: 453,
    etLtsgStatNm: "stop-And-Remain", etLtsgRmdrCs: 36001,
    nwPdsgStatNm: "dark", nwPdsgRmdrCs: null,
    wtStsgStatNm: null, wtStsgRmdrCs: null,
    ntUtsgStatNm: "protected-Movement-Allowed", ntUtsgRmdrCs: 10,
  });
  expect(r).toEqual({ id: 1850, at, moves: [[0, 1, at + 45300], [4, 3, at + 10000], [23, 0, at + 10000]] });
});

it("쓸 수 없는 행은 null이다", () => {
  expect(parseRow({ itstId: null, trsmUtcTime: at })).toBeNull();
  expect(parseRow({ itstId: "1", trsmUtcTime: null, ntStsgStatNm: "dark" })).toBeNull();
  expect(parseRow({ itstId: "1", trsmUtcTime: at })).toBeNull();
});
