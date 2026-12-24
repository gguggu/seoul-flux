import { loadDistricts, loadIntersections, loadModel, loadRoads } from "./data.ts";
import { SignalField } from "./field.ts";
import { Flow } from "./flow.ts";
import { LivePoller, visibleDistricts } from "./live.ts";
import { createMap } from "./map.ts";
import { buildLegs } from "./network.ts";
import { dayTypeOf, epochOf, seoulTime } from "./shared/clock.ts";
import type { Reading } from "./shared/live.ts";
import { type DayType, DIRECTIONS, type Model, movementIndex, type State } from "./shared/signal.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const [clock, day, sources, detail, notice, nowButton, slider, dayTypeSelect] =
  [$("clock"), $("day"), $("sources"), $("detail"), $("notice"), $<HTMLButtonElement>("now"), $<HTMLInputElement>("time"), $<HTMLSelectElement>("daytype")];
const speedButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-speed]")];

const NO_READINGS: ReadonlyMap<number, Reading> = new Map();
const WARM_UP = 240;
const DAY_NAMES: Record<DayType, string> = { weekday: "평일", sat: "토요일", sun: "일요일, 공휴일" };
const STATE_NAMES = [["unknown", "모름"], ["green", "녹색"], ["amber", "황색"], ["red", "적색"]] as const;
const DIRECTION_NAMES: Record<(typeof DIRECTIONS)[number], string> = { NT: "북쪽", ET: "동쪽", ST: "남쪽", WT: "서쪽", NE: "북동쪽", SE: "남동쪽", SW: "남서쪽", NW: "북서쪽" };

function fail(message: string, error: unknown) {
  console.error(error);
  notice.textContent = message;
  notice.hidden = false;
}

async function start() {
  const [intersections, roads, districts] = await Promise.all([loadIntersections(), loadRoads(), loadDistricts()]);
  const poller = new LivePoller();
  const field = new SignalField(intersections, roads);
  const legs = buildLegs(field.approaches, field.centers);
  const flow = new Flow(legs);
  const flowStates = new Uint8Array(legs.length);
  /** 흐름이 계산된 시각(초). 시각을 크게 옮기면 WARM_UP초 전부터 다시 계산한다 */
  let flowAt = 0, flowType: DayType | undefined, stepCost = 0;

  // 화면의 시각 = anchor + (실제 경과 시간 * 배속)
  let live = true, speed = 1, anchorSim = Date.now(), anchorReal = Date.now();
  const simulated = () => (live ? Date.now() + poller.offset : anchorSim + (Date.now() - anchorReal) * speed);
  const moveTo = (epoch: number) => { anchorSim = epoch; anchorReal = Date.now(); live = false; };

  let model: Model | undefined, wanted: DayType | undefined, selected: number | null = null, lastSecond = -1;
  const view = await createMap($("map"), field, legs, (id) => { selected = id; view.select(id); lastSecond = -1; });

  async function useModel(type: DayType) {
    wanted = type;
    try {
      const m = await loadModel(type);
      if (wanted !== type) return;
      model = m;
      notice.hidden = true;
      lastSecond = -1;
    } catch (e) {
      if (wanted !== type) return;
      model = undefined;
      view.clear();
      sources.textContent = "";
      detail.hidden = true;
      fail(`${DAY_NAMES[type]} 신호 데이터를 불러오지 못했습니다. 연결을 확인하고 새로고침하세요.`, e);
      setTimeout(() => { if (wanted === type && !model) void useModel(type); }, 15_000);
    }
  }

  function renderDetail(second: number, epoch: number) {
    detail.hidden = selected === null;
    if (selected === null || !model) return;
    const schedule = model.schedules[selected];
    const reading = live ? poller.readings.get(selected) : undefined;
    const { states: s, live: measured } = field.statesOf(selected, model, second, reading, epoch);
    const used = new Set(schedule?.plans.flatMap((p) => p.moves.map(([m]) => m)));
    if (reading) for (const [m, , until] of reading.moves) if (epoch < until) used.add(m);
    const anyMeasured = measured.includes(1);
    const rows = DIRECTIONS.flatMap((d, i) => {
      const cells = [0, 1, 2].map((k) => movementIndex(i, k));
      if (!cells.some((m) => used.has(m))) return [];
      const td = cells.map((m) => { const [cls, label] = STATE_NAMES[s[m]]; return used.has(m) ? `<td class="${cls}${anyMeasured && !measured[m] ? " guess" : ""}">${label}</td>` : `<td class="none"></td>`; });
      return [`<tr><th scope="row">${DIRECTION_NAMES[d]}</th>${td.join("")}</tr>`];
    });
    const accuracy = model.accuracy[selected];
    const tested = model.testedOn && `${Number(model.testedOn.slice(4, 6))}월 ${Number(model.testedOn.slice(6))}일`;
    const h2 = document.createElement("h2");
    h2.textContent = field.names.get(selected) ?? "";
    detail.innerHTML = `<button class="close" type="button" aria-label="닫기">×</button>`
      + (rows.length ? `<table><thead><tr><th scope="col">오는 방향</th><th scope="col">직진</th><th scope="col">좌회전</th><th scope="col">보행</th></tr></thead><tbody>${rows.join("")}</tbody></table>` : "")
      + (anyMeasured ? `<p class="measured">${Math.max(0, Math.round((epoch - reading!.at) / 1000))}초 전 실측입니다. 흐린 칸은 예측입니다.</p>` : "")
      + `<p>${!rows.length ? "이 교차로는 신호 기록이 없습니다." : anyMeasured ? "" : "지난 기록으로 계산한 예측입니다."}${rows.length && accuracy !== undefined && tested ? ` ${tested} 실제 신호와 ${Math.round(accuracy * 100)}% 일치한 예측 모델을 씁니다.` : ""}</p>`;
    detail.prepend(h2);
  }
  detail.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest(".close")) { selected = null; view.select(null); lastSecond = -1; }
  });

  function frame() {
    requestAnimationFrame(frame);
    const epoch = simulated();
    const t = seoulTime(epoch);
    if (t.second === lastSecond) { drawFlow(epoch); return; }
    if (t.dayType !== wanted) void useModel(t.dayType);
    lastSecond = t.second;
    const two = (n: number) => String(n).padStart(2, "0");
    clock.textContent = `${two(Math.floor(t.second / 3600))}:${two(Math.floor(t.second / 60) % 60)}:${two(t.second % 60)}`;
    day.textContent = `${Number(t.date.slice(5, 7))}월 ${Number(t.date.slice(8))}일, ${DAY_NAMES[t.dayType]} 신호`;
    dayTypeSelect.value = t.dayType;
    if (document.activeElement !== slider || live) slider.value = String(t.second);
    nowButton.setAttribute("aria-pressed", String(live));
    for (const b of speedButtons) b.setAttribute("aria-pressed", String(Number(b.dataset.speed) === (live ? 1 : speed)));
    if (!model || model.dayType !== t.dayType) return;
    if (live) field.update(model, t.second, poller.readings, epoch);
    else field.update(model, t.second);
    sources.textContent = `실측 ${field.measured.length.toLocaleString("ko")}곳, 예측 ${field.predicted.toLocaleString("ko")}곳`;
    renderDetail(t.second, epoch);
    const m = model, readings = live ? poller.readings : NO_READINGS;
    view.signals((i) => field.statesOf(field.approaches[i].id, m, t.second, readings.get(field.approaches[i].id), epoch).states[movementIndex(field.approaches[i].direction, 1)] as State);
    drawFlow(epoch);
  }

  function drawFlow(epoch: number) {
    if (!model || model.dayType !== wanted) return;
    const target = Math.floor(epoch / 1000);
    // 서버 시각 보정으로 1~2초 되돌아가는 것은 무시한다
    if (flowType !== model.dayType || target < flowAt - 3 || target - flowAt > WARM_UP) { flow.reset(); flowAt = target - WARM_UP; flowType = model.dayType; }
    // 밀린 시간은 화면이 멈추지 않을 만큼씩 나눠 따라잡는다
    const started = performance.now();
    while (flowAt < target && performance.now() - started < 9) {
      // 느린 기기는 여러 초를 한 번에 진행해 재생을 따라간다
      const seconds = stepCost > 4 ? Math.min(8, target - flowAt) : 1;
      const before = performance.now();
      flowAt += seconds;
      if (flowAt < target) field.fillStraight(flowStates, model, seoulTime(flowAt * 1000).second, live ? poller.readings : NO_READINGS, flowAt * 1000);
      flow.step(flowAt < target ? flowStates : field.straight, seconds);
      if (flowAt < target) stepCost = performance.now() - before;
    }
    view.draw(target - flowAt < 3 ? flow : null, Math.min(1, Math.max(0, epoch / 1000 - flowAt)));
  }

  nowButton.onclick = () => { live = true; speed = 1; lastSecond = -1; };
  slider.oninput = () => { moveTo(epochOf(seoulTime(simulated()).date, Number(slider.value))); lastSecond = -1; };
  for (const b of speedButtons) b.onclick = () => { if (live && b.dataset.speed === "1") return; moveTo(simulated()); speed = Number(b.dataset.speed); lastSecond = -1; };
  dayTypeSelect.onchange = () => {
    // 오늘부터 앞으로 가장 가까운 해당 요일로 옮긴다
    const { second } = seoulTime(simulated());
    for (let i = 0; i < 14; i++) {
      const { date } = seoulTime(Date.now() + i * 86_400_000);
      if (dayTypeOf(date) === dayTypeSelect.value) { moveTo(epochOf(date, second)); break; }
    }
    lastSecond = -1;
  };
  frame();

  // 보고 있을 때만 실측을 요청한다. 실제 T-Data 호출 간격은 서버가 정한다
  const poll = async () => {
    if (live && !document.hidden) {
      const bounds = view.map.getBounds();
      await poller.poll(visibleDistricts(districts, field.centers, (lon, lat) => bounds.contains([lon, lat])));
    }
    setTimeout(poll, 5_000);
  };
  void poll();
}

start().catch((e) => fail("지도를 불러오지 못했습니다. 연결을 확인하고 새로고침하세요.", e));
