import { expect, it } from "vitest";
import { parseIntersections, parseRoads } from "./intersections.ts";

const H = '\uFEFF"ITST_ID","ITST_NM","MAP_CTPT_INT_LAT","MAP_CTPT_INT_LOT","LANE_WIDTH"\n';

it("자릿수가 밀린 좌표를 고치고, 고쳐도 서울 밖이면 버린다", () => {
  const { list, dropped } = parseIntersections(H + '"1",이촌역앞,37.5231971,126.9713254,\n"2",가좌사거리,0.3757238,1.2691475,\n"3",어딘가,0,0,\n"4","A,B",37.5795564,12.7002139,\n');
  expect(list[0]).toEqual([1, "이촌역앞", 37.5231971, 126.9713254]);
  expect(list[1][2]).toBeCloseTo(37.57238, 5);
  expect(list[1][3]).toBeCloseTo(126.91475, 5);
  expect(list[2]).toEqual([4, "A,B", 37.5795564, 127.002139]);
  expect(dropped).toEqual([3]);
});

it("신호가 걸린 차로의 증분 좌표를 이어 접근로 하나로 만든다", () => {
  const conn = '"ITST_ID","LANE_ID","LANE_CNNC_ID","SIGNL_PERM_MUVR_NM","SIGNLGROUP_CD"\n"7",1.0,9.0,maneuverStraightAllowed,"20"\n"7",2.0,9.0,maneuverStraightAllowed,"20"\n"7",3.0,9.0,maneuverStraightAllowed,"10"\n';
  const lane = '"ITST_ID","LANE_ID","PERM_DRC_CD","LANE_TYPE_CD"\n"7",1.0,"0","0"\n"7",2.0,"0","0"\n"7",3.0,"0","3"\n';
  const node = '"ITST_ID","LANE_ID","NODE_ORDR","OFST_XAXS_CRDNT","OFST_YAXS_CRDNT"\n"7",1.0,1.0,5000.0,100.0\n"7",1.0,0.0,1500.0,0.0\n"7",2.0,0.0,1500.0,300.0\n"7",2.0,1.0,4000.0,0.0\n';
  // 차로 종류 3(횡단보도)은 빼고, 짝수 개면 앞쪽 차로를 고른다
  expect(parseRoads(conn, lane, node)).toEqual([[7, 1, [15, 0, 65, 1]]]);
});

it("차로 종류가 비어 있어도 차량 차로로 본다", () => {
  const conn = '"ITST_ID","LANE_ID","SIGNLGROUP_CD"\n"8",1.0,"40"\n';
  const lane = '"ITST_ID","LANE_ID","PERM_DRC_CD","LANE_TYPE_CD"\n"8",1.0,"0",\n';
  const node = '"ITST_ID","LANE_ID","NODE_ORDR","OFST_XAXS_CRDNT","OFST_YAXS_CRDNT"\n"8",1.0,0.0,-1500.0,0.0\n"8",1.0,1.0,-5000.0,0.0\n';
  expect(parseRoads(conn, lane, node)).toEqual([[8, 3, [-15, 0, -65, 0]]]);
});
