import type { Intersection, Road } from "../src/shared/signal.ts";

const splitRow = (line: string) => Array.from(line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g), (m) => (m[1] ?? m[2]).replaceAll('""', '"'));

function* rows(csv: string, wanted: string[]) {
  const lines = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const head = splitRow(lines[0]);
  const at = wanted.map((n) => {
    const i = head.indexOf(n);
    if (i < 0) throw new Error(`CSV에 ${n} 컬럼이 없습니다`);
    return i;
  });
  for (const line of lines.slice(1)) { const r = splitRow(line); yield at.map((i) => r[i]); }
}

/** 소수점이 한두 자리 밀린 값을 되돌린다. 되돌릴 수 없으면 undefined. */
function rescale(value: number, min: number, max: number) {
  for (const scale of [1, 10, 100]) {
    const v = scale === 1 ? value : Number((value * scale).toFixed(7));
    if (v > min && v < max) return v;
  }
}

/** T-Data 10144 교차로 MAP 정보 */
export function parseIntersections(csv: string): { list: Intersection[]; dropped: number[] } {
  const list: Intersection[] = [], dropped: number[] = [];
  for (const [id, name, y, x] of rows(csv, ["ITST_ID", "ITST_NM", "MAP_CTPT_INT_LAT", "MAP_CTPT_INT_LOT"])) {
    const lat = rescale(Number(y), 37.4, 37.72), lon = rescale(Number(x), 126.7, 127.3);
    if (lat && lon) list.push([Number(id), name, lat, lon]);
    else dropped.push(Number(id));
  }
  return { list, dropped };
}

const DIRECTION_OF_GROUP: Record<string, number> = { 10: 0, 20: 1, 30: 2, 40: 3, 50: 4, 60: 5, 70: 6, 80: 7 };

/**
 * T-Data 10146(신호연결), 10145(차로), 10147(노드)로 접근로마다 가운데 차로 하나를 고른다.
 * 노드 좌표는 cm 단위이고 직전 점 기준 증분이다.
 */
export function parseRoads(connections: string, lanes: string, nodes: string): Road[] {
  // 3은 횡단보도다. 차량 차로는 0이지만 비어 있는 교차로도 많다
  const crosswalks = new Set<string>();
  for (const [id, lane, type] of rows(lanes, ["ITST_ID", "LANE_ID", "LANE_TYPE_CD"])) if (type === "3") crosswalks.add(`${id}/${Number(lane)}`);
  const groups = new Map<string, Set<number>>();
  for (const [id, lane, group] of rows(connections, ["ITST_ID", "LANE_ID", "SIGNLGROUP_CD"])) {
    const direction = DIRECTION_OF_GROUP[group];
    if (direction === undefined || crosswalks.has(`${id}/${Number(lane)}`)) continue;
    const key = `${id}/${direction}`;
    if (!groups.has(key)) groups.set(key, new Set());
    groups.get(key)!.add(Number(lane));
  }
  const points = new Map<string, [number, number, number][]>();
  for (const [id, lane, order, x, y] of rows(nodes, ["ITST_ID", "LANE_ID", "NODE_ORDR", "OFST_XAXS_CRDNT", "OFST_YAXS_CRDNT"])) {
    const key = `${id}/${Number(lane)}`;
    if (!points.has(key)) points.set(key, []);
    points.get(key)!.push([Number(order), Number(x), Number(y)]);
  }
  const roads: Road[] = [];
  for (const [key, set] of groups) {
    const [id, direction] = key.split("/").map(Number);
    const usable = [...set].sort((a, b) => a - b).filter((l) => (points.get(`${id}/${l}`)?.length ?? 0) > 1);
    if (!usable.length) continue;
    const path: number[] = [];
    let x = 0, y = 0;
    for (const [, dx, dy] of points.get(`${id}/${usable[Math.floor((usable.length - 1) / 2)]}`)!.sort((a, b) => a[0] - b[0])) {
      x += dx; y += dy;
      path.push(Math.round(x / 100), Math.round(y / 100));
    }
    roads.push([id, direction, path]);
  }
  return roads;
}
