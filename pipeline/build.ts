/**
 * node pipeline/build.ts <weekday|sat|sun> --train 20261221,20261222 --test 20261223[,...] [--data data] [--dry]
 *
 * data/raw/<날짜>.zip   T-Data 10384 현시본
 * data/csv/             T-Data 10144 crossroad.csv, 10145 lane.csv, 10146 signalconn.csv, 10147 node.csv
 *
 * 첫 번째 --test 날짜로 잰 교차로별 정확도를 모델 파일에 함께 저장한다.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { parseArgs } from "node:util";
import { Worker } from "node:worker_threads";
import type { DayType, Model } from "../src/shared/signal.ts";
import { parseIntersections, parseRoads } from "./intersections.ts";
import { openGrid, saveGrid, scanZip } from "./scan.ts";
import { emptyScore, type Score } from "./score.ts";
import type { Result } from "./worker.ts";

const { values, positionals: [dayType] } = parseArgs({
  allowPositionals: true,
  options: { train: { type: "string" }, test: { type: "string", default: "" }, data: { type: "string", default: "data" }, dry: { type: "boolean", default: false } },
});
const dates = (s: string | undefined) => (s ? s.split(",") : []);
const [train, test] = [dates(values.train), dates(values.test)];
if (!["weekday", "sat", "sun"].includes(dayType) || !train.length) throw new Error("사용법: build.ts <weekday|sat|sun> --train 날짜,... [--test 날짜,...]");
const leaked = train.filter((d) => test.includes(d));
if (leaked.length) throw new Error(`학습과 검증에 같은 날이 있습니다: ${leaked}`);

const csv = (name: string) => readFile(`${values.data}/csv/${name}.csv`, "utf8");
const { list, dropped } = parseIntersections(await csv("crossroad"));
const located = new Set(list.map(([id]) => id));
if (dropped.length) console.log("좌표를 쓸 수 없어 제외:", dropped.join(", "));

await mkdir(`${values.data}/grid`, { recursive: true });
const gridPath = (d: string) => `${values.data}/grid/${d}.bin`;
const ids = new Set<number>();
for (const d of [...train, ...test]) {
  if (!existsSync(gridPath(d))) { console.log("스캔", d); await saveGrid(gridPath(d), await scanZip(`${values.data}/raw/${d}.zip`)); }
  if (!train.includes(d)) continue;
  const g = await openGrid(gridPath(d));
  for (const id of g.ids) if (located.has(id)) ids.add(id);
  await g.close();
}

const queue = [...ids].sort((a, b) => a - b);
const results: Result[] = [];
await Promise.all(Array.from({ length: Math.max(1, availableParallelism() - 2) }, () => new Promise<void>((resolve, reject) => {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { workerData: { train: train.map(gridPath), test: test.map(gridPath) } });
  const next = () => {
    const id = queue.pop();
    if (id === undefined) { void w.terminate(); resolve(); } else w.postMessage({ id });
  };
  w.on("message", (r: Result) => { results.push(r); next(); });
  w.on("error", reject);
  next();
})));
results.sort((a, b) => a.id - b.id);

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1).padStart(5) : "    -");
test.forEach((d, i) => {
  const all = emptyScore();
  const each: number[] = [];
  for (const { scores } of results) {
    const s = scores[i];
    if (!s) continue;
    for (const k of ["correct", "total", "unknown"] as const satisfies (keyof Score)[]) s[k].forEach((v, h) => { all[k][h] += v; });
    if (sum(s.total)) each.push(sum(s.correct) / sum(s.total));
  }
  console.log(`\n검증 ${d}: 정확도 ${pct(sum(all.correct), sum(all.total))}%  모름 ${pct(sum(all.unknown), sum(all.total) + sum(all.unknown))}%  교차로 ${each.length}개 중 95% 이상 ${each.filter((x) => x >= 0.95).length}개, 80% 미만 ${each.filter((x) => x < 0.8).length}개`);
  console.log("시  정확도  모름  표본(만)");
  for (let h = 0; h < 24; h++) console.log(`${String(h).padStart(2, "0")}  ${pct(all.correct[h], all.total[h])}  ${pct(all.unknown[h], all.total[h] + all.unknown[h])}  ${(all.total[h] / 1e4).toFixed(0)}`);
});

const model: Model = { dayType: dayType as DayType, trainedOn: train, testedOn: test[0] ?? null, schedules: {}, accuracy: {} };
for (const { id, schedule, scores } of results) {
  if (!schedule.plans.some((p) => p.moves.length)) continue;
  model.schedules[id] = schedule;
  const s = scores[0];
  if (s && sum(s.total)) model.accuracy[id] = Number((sum(s.correct) / sum(s.total)).toFixed(3));
}
console.log(`\n모델 교차로 ${Object.keys(model.schedules).length}개, 계획 수 평균 ${(sum(results.map((r) => r.schedule.plans.length)) / results.length).toFixed(1)}`);
if (!values.dry) {
  await mkdir("public/data", { recursive: true });
  await writeFile(`public/data/model-${dayType}.json`, JSON.stringify(model));
  await writeFile("public/data/intersections.json", JSON.stringify(list));
  await writeFile("public/data/roads.json", JSON.stringify(parseRoads(await csv("signalconn"), await csv("lane"), await csv("node")).filter(([id]) => located.has(id))));
}
