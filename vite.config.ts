import { readFileSync } from "node:fs";
import { type Connect, loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";
import { LiveFeed } from "./server/live-feed.ts";

/** 개발과 미리보기 서버에 /api/live를 붙인다. 키는 서버에만 있고 번들에 들어가지 않는다. */
function live(key: string | undefined): Plugin {
  const feed = key ? new LiveFeed({ key, districts: Object.keys(JSON.parse(readFileSync("public/data/districts.json", "utf8"))) }) : null;
  const handler: Connect.NextHandleFunction = async (req, res) => {
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    if (!feed) { res.statusCode = 503; res.end('{"error":"TDATA_API_KEY가 없습니다"}'); return; }
    const codes = new URL(req.url ?? "/", "http://localhost").searchParams.get("sgg")?.split(",") ?? [];
    res.end(JSON.stringify(await feed.get(codes)));
  };
  return {
    name: "live-readings",
    configureServer: (s) => { s.middlewares.use("/api/live", handler); },
    configurePreviewServer: (s) => { s.middlewares.use("/api/live", handler); },
  };
}

export default defineConfig(({ mode, command, isPreview }) => ({
  plugins: mode === "test" || (command === "build" && !isPreview) ? [] : [live(loadEnv(mode, process.cwd(), "").TDATA_API_KEY)],
}));
