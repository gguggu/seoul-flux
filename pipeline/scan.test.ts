import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { stateCode } from "../src/shared/signal.ts";
import { scan, stateFromBytes } from "./scan.ts";

const HEADER = "DATA_ID,TRSM_UTC_TIME,TRSM_YEAR,ITST_ID,NT_STSG_STAT_NM,NT_BSSG_STAT_NM,NT_LTSG_STAT_NM,ET_BSSG_STAT_NM,ET_PDSG_STAT_NM,NW_STSG_STAT_NM,RGTR_ID\n";
const row = (utc: number, id: number, ...s: string[]) => `SPAT-x,${utc},2026,${id},${s.join(",")},v2x\n`;
const T = 1797865560242; // 서울 2026-12-22 00:06:00
const move = (lo: number, hi: number, m: number) => (m < 16 ? lo >>> (2 * m) : hi >>> (2 * (m - 16))) & 3;

const csv = HEADER
  + row(T, 1850, "protected-Movement-Allowed", "stop-And-Remain", "stop-And-Remain", "", "permissive-clearance", "permissive-Movement-Allowed")
  + row(T + 1000, 7, "dark", "", "", "", "", "stop-And-Remain");

describe("scan", () => {
  it("헤더 이름으로 컬럼을 찾고 서울 초에 기록한다", async () => {
    const g = await scan(Readable.from([Buffer.from(csv)]), 4);
    expect(g.ids).toEqual([1850, 7]);
    const [lo, hi] = [g.lo[360], g.hi[360]];
    expect(hi >>> 31).toBe(1);
    expect(move(lo, hi, 0)).toBe(1); // NT 직진
    expect(move(lo, hi, 1)).toBe(3); // NT 좌회전
    expect(move(lo, hi, 5)).toBe(2); // ET 보행
    expect(move(lo, hi, 21)).toBe(1); // NW 직진
    expect(g.hi[359] >>> 31).toBe(0);
    expect(move(g.lo[86400 + 361], g.hi[86400 + 361], 0)).toBe(0); // dark는 모름
    expect(move(g.lo[86400 + 361], g.hi[86400 + 361], 21)).toBe(3);
  });

  it("줄이 청크 중간에서 잘려도 결과가 같다", async () => {
    const whole = await scan(Readable.from([Buffer.from(csv)]), 4);
    const b = Buffer.from(csv);
    const pieces = Array.from({ length: Math.ceil(b.length / 7) }, (_, i) => b.subarray(i * 7, i * 7 + 7));
    const cut = await scan(Readable.from(pieces), 4);
    expect(cut.ids).toEqual(whole.ids);
    expect(Buffer.compare(Buffer.from(cut.lo.buffer), Buffer.from(whole.lo.buffer))).toBe(0);
  });

  it("필수 컬럼이 없으면 오류를 낸다", async () => {
    await expect(scan(Readable.from([Buffer.from("A,B\n1,2\n")]))).rejects.toThrow(/TRSM_UTC_TIME/);
  });

  it("바이트 판별이 이름 판별과 같다", () => {
    for (const n of ["protected-Movement-Allowed", "permissive-Movement-Allowed", "protected-clearance", "permissive-clearance", "stop-And-Remain", "stop-Then-Proceed", "dark", "unavailable", "caution-Conflicting-Traffic", "pre-Movement", ""])
      expect(stateFromBytes(Buffer.from(`${n},`), 0, n.length), n).toBe(stateCode(n));
  });
});
