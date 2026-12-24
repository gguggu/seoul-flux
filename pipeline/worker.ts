import { parentPort, workerData } from "node:worker_threads";
import type { Schedule } from "../src/shared/signal.ts";
import { type DaySeries, learn } from "./learn.ts";
import { openGrid } from "./scan.ts";
import { type Score, score } from "./score.ts";

export type Job = { id: number };
export type Result = { id: number; schedule: Schedule; scores: (Score | null)[] };

const { train, test } = workerData as { train: string[]; test: string[] };
const [trainGrids, testGrids] = await Promise.all([train, test].map((paths) => Promise.all(paths.map(openGrid))));

parentPort!.on("message", async ({ id }: Job) => {
  const days = (await Promise.all(trainGrids.map((g) => g.day(id)))).filter((d): d is DaySeries => !!d);
  const schedule = learn(days);
  const scores = await Promise.all(testGrids.map(async (g) => { const d = await g.day(id); return d ? score(schedule, d) : null; }));
  parentPort!.postMessage({ id, schedule, scores } satisfies Result);
});
