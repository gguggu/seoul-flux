import { spawn } from "node:child_process";
import { open } from "node:fs/promises";
import type { Readable } from "node:stream";
import { DAY, DIRECTIONS, KINDS, movementIndex, type State } from "../src/shared/signal.ts";

/**
 * 하루치 교차로별 1초 상태. 위치는 교차로 순번 * 86400 + 서울 자정 기준 초.
 * 이동류 0..15는 lo, 16..23은 hi에 2비트씩 들어가고 hi의 최상위 비트는 관측 여부다.
 */
export type DayGrid = { ids: number[]; lo: Uint32Array; hi: Uint32Array };

export const SEEN = 0x80000000;
const COMMA = 44, LF = 10, CR = 13, P = 112, S = 115;
const SEOUL_OFFSET = 9 * 3600;

/** stateCode와 같은 판별을 문자열을 만들지 않고 길이와 첫 글자로 한다. */
export function stateFromBytes(b: Uint8Array, start: number, end: number): State {
  const n = end - start;
  if (n === 0) return 0;
  if (b[start] === P) return n === 26 || n === 27 ? 1 : n === 19 || n === 20 ? 2 : 0;
  return b[start] === S && n === 15 ? 3 : 0;
}

export async function scan(stream: Readable, capacity = 3000): Promise<DayGrid> {
  const lo = new Uint32Array(capacity * DAY);
  const hi = new Uint32Array(capacity * DAY);
  const ids: number[] = [];
  const slots = new Int32Array(100_000).fill(-1);
  let columns: Int8Array | undefined; // -1 무시, -2 시각, -3 교차로, 0.. 이동류
  let columnCount = 0;

  function readHeader(line: string) {
    const names = line.replace(/^\uFEFF/, "").trim().split(",").map((n) => n.replaceAll('"', ""));
    const wanted = new Map<string, number>([["TRSM_UTC_TIME", -2], ["ITST_ID", -3]]);
    DIRECTIONS.forEach((d, i) => KINDS.forEach((k, j) => wanted.set(`${d}_${k}SG_STAT_NM`, movementIndex(i, j))));
    for (const need of ["TRSM_UTC_TIME", "ITST_ID"]) if (!names.includes(need)) throw new Error(`로그에 ${need} 컬럼이 없습니다`);
    if (!names.some((n) => (wanted.get(n) ?? -1) >= 0)) throw new Error("로그에 *_STAT_NM 컬럼이 없습니다 (현시본 10384가 필요합니다)");
    columns = Int8Array.from(names, (n) => wanted.get(n) ?? -1);
    columnCount = names.length;
  }

  /** 완성된 줄만 처리하고 남은 꼬리의 시작 위치를 돌려준다. */
  function consume(b: Uint8Array, from: number): number {
    const cols = columns!;
    let lineStart = from, field = from, col = 0, time = 0, id = 0, l = 0, h = 0;
    for (let i = from; i < b.length; i++) {
      const c = b[i];
      if (c !== COMMA && c !== LF) continue;
      const kind = col < columnCount ? cols[col] : -1;
      if (kind >= 0) {
        const end = c === LF && b[i - 1] === CR ? i - 1 : i;
        const s = stateFromBytes(b, field, end);
        if (kind < 16) l |= s << (2 * kind);
        else h |= s << (2 * (kind - 16));
      } else if (kind < -1) {
        let n = 0;
        for (let j = field; j < i; j++) if (b[j] >= 48 && b[j] <= 57) n = n * 10 + b[j] - 48;
        if (kind === -2) time = n;
        else id = n;
      }
      field = i + 1;
      col++;
      if (c === LF) {
        if (col === columnCount) {
          let slot = slots[id];
          if (slot === -1) {
            if (ids.length === capacity) throw new Error(`교차로가 ${capacity}개를 넘습니다`);
            slot = slots[id] = ids.push(id) - 1;
          }
          const at = slot * DAY + ((Math.floor(time / 1000) + SEOUL_OFFSET) % DAY);
          lo[at] = l;
          hi[at] = h | SEEN;
        }
        lineStart = i + 1;
        col = 0;
        l = h = 0;
      }
    }
    return lineStart;
  }

  let tail: Buffer = Buffer.alloc(0);
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    let b = tail.length ? Buffer.concat([tail, chunk]) : chunk;
    if (!columns) {
      const end = b.indexOf(LF);
      if (end < 0) { tail = b; continue; }
      readHeader(b.toString("utf8", 0, end));
      b = b.subarray(end + 1);
    }
    tail = Buffer.from(b.subarray(consume(b, 0)));
  }
  if (!columns) throw new Error("로그가 비어 있습니다");
  if (tail.length) consume(Buffer.concat([tail, Buffer.from("\n")]), 0);
  return { ids, lo: lo.subarray(0, ids.length * DAY), hi: hi.subarray(0, ids.length * DAY) };
}

/** 압축을 디스크에 풀지 않고 바로 읽는다. 손상된 압축 파일은 오류로 끝낸다. */
export async function scanZip(path: string): Promise<DayGrid> {
  const child = spawn("unzip", ["-p", path], { stdio: ["ignore", "pipe", "inherit"] });
  child.stdout.setMaxListeners(0);
  const exit = new Promise<number | null>((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  const grid = await scan(child.stdout);
  const code = await exit;
  if (code !== 0) throw new Error(`${path} 압축 해제 실패 (unzip ${code})`);
  return grid;
}

const bytes = (a: Uint32Array | Int32Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

export async function saveGrid(path: string, g: DayGrid) {
  const f = await open(path, "w");
  try {
    for (const part of [Int32Array.of(g.ids.length), Int32Array.from(g.ids), g.lo, g.hi]) {
      const b = bytes(part);
      for (let i = 0; i < b.length; i += 1 << 28) await f.writeFile(b.subarray(i, i + (1 << 28)));
    }
  } finally { await f.close(); }
}

/** 한 교차로의 하루만 읽는다. 여러 날을 동시에 메모리에 올리지 않기 위해서다. */
export async function openGrid(path: string) {
  const f = await open(path, "r");
  const read = async (at: number, a: Uint32Array | Int32Array) => {
    const { bytesRead } = await f.read(bytes(a), 0, a.byteLength, at);
    if (bytesRead !== a.byteLength) throw new Error(`${path} 파일이 잘렸습니다`);
    return a;
  };
  const [n] = await read(0, new Int32Array(1));
  const ids = await read(4, new Int32Array(n));
  const slot = new Map(Array.from(ids, (id, i) => [id, i]));
  const base = 4 + 4 * n;
  return {
    ids: Array.from(ids),
    async day(id: number): Promise<{ lo: Uint32Array; hi: Uint32Array } | undefined> {
      const i = slot.get(id);
      if (i === undefined) return undefined;
      const lo = new Uint32Array(DAY), hi = new Uint32Array(DAY);
      await read(base + i * DAY * 4, lo);
      await read(base + (n + i) * DAY * 4, hi);
      return { lo, hi };
    },
    close: () => f.close(),
  };
}
