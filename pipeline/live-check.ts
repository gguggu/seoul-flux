/**
 * pnpm live:check
 * 25개 구를 한 번씩 불러(호출 25회) 지금 신호와 예측을 비교하고 public/data/districts.json을 만든다.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { seoulTime } from "../src/shared/clock.ts";
import { stateAt } from "../src/shared/evaluate.ts";
import { parseRow, STALE_MS } from "../src/shared/live.ts";
import type { Model } from "../src/shared/signal.ts";

const key = process.env.TDATA_API_KEY;
if (!key) throw new Error(".env에 TDATA_API_KEY가 필요합니다");
const { dayType } = seoulTime(Date.now());
const path = `public/data/model-${dayType}.json`;
const model: Model | null = existsSync(path) ? JSON.parse(await readFile(path, "utf8")) : null;

const districts: Record<string, number[]> = {};
let fresh = 0, stale = 0, correct = 0, total = 0, perfect = 0, compared = 0, left = "";
for (let i = 1; i <= 25; i++) {
  const code = String(11000 + i * 10);
  const q = new URLSearchParams({ apikey: key, sggCd: code, type: "json", pageNo: "1", numOfRows: "1000" });
  const r = await fetch(`https://t-data.seoul.go.kr/apig/apiman-gateway/tapi/v2xSignalPhaseTimingFusionCurrentInfo/1.0?${q}`);
  if (!r.ok) throw new Error(`${code}: HTTP ${r.status}`);
  left = r.headers.get("x-ratelimit-remaining") ?? "?";
  const rows = (await r.json()) as Record<string, unknown>[];
  districts[code] = rows.map((x) => Number(x.itstId)).sort((a, b) => a - b);
  for (const row of rows) {
    const reading = parseRow(row);
    if (!reading || Date.now() - reading.at > STALE_MS) { stale++; continue; }
    fresh++;
    const schedule = model?.schedules[reading.id];
    if (!schedule) continue;
    // 늘 같은 색인 이동류는 빼고 비교한다
    const moving = new Set(schedule.plans.flatMap((p) => p.moves).filter(([, runs]) => runs.some(([, s]) => s === 1) && runs.some(([, s]) => s === 3)).map(([m]) => m));
    const predicted = stateAt(schedule, seoulTime(reading.at).second);
    const checks = reading.moves.filter(([m]) => moving.has(m)).map(([m, s]) => predicted[m] === s);
    if (!checks.length) continue;
    compared++;
    total += checks.length;
    correct += checks.filter(Boolean).length;
    if (checks.every(Boolean)) perfect++;
  }
  await sleep(300);
}
await writeFile("public/data/districts.json", JSON.stringify(districts));
console.log(`수신 ${fresh}곳, 오래된 값 ${stale}곳, 남은 호출 ${left}회`);
console.log(model ? `${dayType} 예측 일치율 ${((100 * correct) / total).toFixed(1)}%, 전부 일치한 교차로 ${perfect}/${compared}` : `${dayType} 모델이 없어 비교하지 않았습니다`);
