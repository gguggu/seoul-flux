# 실측 반영 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 하루 1,000회 안에서 보고 있는 구의 신호를 실측으로 덮어쓰고, 잔여시간이 끝나면 예측으로 돌린다.

**Architecture:** 서버가 키를 갖고 구 단위로 T-Data를 호출한다. 호출 간격은 응답 헤더의 남은 횟수와 초기화까지 남은 시간으로 정한다. 브라우저는 받은 실측을 이동류별 만료 시각까지만 쓴다.

**Tech Stack:** 기존과 같음. 개발과 미리보기는 Vite 미들웨어로 제공하고, 배포용 연결은 5단계에서 정한다.

**Spec:** `docs/superpowers/specs/2026-12-24-seoul-flux-design.md` (3단계)

## Global Constraints

- 키는 `.env`의 `TDATA_API_KEY`에만 있다. 브라우저로 보내거나 기록에 남기지 않는다.
- 하루 1,000회를 넘지 않는다. 보는 사람이 없으면 호출하지 않는다.
- 전송된 지 60초가 넘은 응답은 버린다. 잔여시간 `36000` 이상은 모르는 값이다.
- 실측은 `전송 시각 + 잔여시간`까지, 잔여시간을 모르면 전송 후 10초까지만 유효하다.
- API가 없거나 멈춰도 예측만으로 계속 동작한다.

## Review Focus

- 여러 사람이 동시에 요청해도 T-Data 호출은 한 번이다 (Task 1).
- 사용자의 컴퓨터 시계가 틀려도 서버 시각 기준으로 계산한다 (Task 2).
- 시각을 옮긴 상태에서는 실측을 섞지 않는다 (Task 2).
- `dark`나 점멸은 실측이어도 적색이 아니라 모름이다 (Task 1).
- 없는 구 코드를 보내도 호출을 쓰지 않는다 (Task 1).

### Task 1: 응답 해석과 호출 관리
**Files:** `src/shared/live.ts`, `server/live-feed.ts`, `vite.config.ts` + 테스트

- [x] `parseRow(row): Reading | null`, `type Reading = { id: number; at: number; moves: [movement: number, state: State, until: number][] }`
- [x] `new LiveFeed({ key, districts, fetch?, now? }).get(codes): Promise<{ now: number; readings: Reading[] }>`
- [x] `GET /api/live?sgg=11230,11220`. 키가 없으면 503.

### Task 2: 화면 반영
**Files:** `src/field.ts`, `src/live.ts`, `src/main.ts`, `src/map.ts` + 테스트

- [x] 실측이 유효한 이동류만 덮어쓴다. 실측 교차로는 흰 점으로 표시하고 개수를 센다.
- [x] 교차로 정보에 실측인지 예측인지, 몇 초 전 값인지 보여준다.

### Task 3: 대조 도구
**Files:** `pipeline/live-check.ts`, `public/data/districts.json`

- [x] `pnpm live:check`가 25개 구를 한 번씩 호출해 예측과의 일치율을 출력하고 구별 교차로 목록을 저장한다.
