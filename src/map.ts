import { MapboxOverlay } from "@deck.gl/mapbox";
import { LineLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";
import { Map as MapLibre, NavigationControl, setWorkerUrl, type StyleSpecification } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Approach, SignalField } from "./field.ts";
import type { Flow } from "./flow.ts";
import type { Leg } from "./network.ts";
import type { State } from "./shared/signal.ts";

setWorkerUrl(workerUrl);

const STYLE = "https://tiles.openfreemap.org/styles/dark";
const LAND = "#131c2b", RIVER = "#22344f";
type Rgba = [number, number, number, number];
/** 적색은 뒤로 물리고 녹색이 떠오르게 한다. 색을 구분하기 어려워도 밝기와 굵기로 읽힌다. */
const COLORS: Rgba[] = [[122, 136, 156, 70], [61, 240, 181, 80], [255, 192, 74, 200], [224, 82, 106, 85]];
/** 빛 무늬가 화면에서 앞으로 흐르는 간격(px)과 속도(px/초). 천천히 움직이는 넓은 화면에서 방향을 알려준다 */
const PULSE = 56, PULSE_SPEED = 32;
/** 이 배율부터 정지선에 직진, 좌회전 화살표를 그린다 */
const ARROW_ZOOM = 15.3;

/** 꼬리에서 머리로 갈수록 진해지는 선 */
class LightLayer extends LineLayer {
  static layerName = "LightLayer";
  getShaders() {
    return { ...super.getShaders(), inject: { "fs:DECKGL_FILTER_COLOR": "color.a *= geometry.uv.x;" } };
  }
}

// 매번 새 객체를 넘기면 deck.gl이 글자 그림을 다시 만든다
const ARROW_GLYPHS = ["↑", "←"], ARROW_FONT = { sdf: true };

type Arrow = { text: string; position: [number, number]; angle: number; state: State };

/** 신호가 주인공이 되도록 바탕 지도를 강, 녹지, 동네 이름만 남긴다. */
async function baseStyle(): Promise<StyleSpecification> {
  const r = await fetch(STYLE);
  if (!r.ok) throw new Error(`바탕 지도를 받지 못했습니다 (${r.status})`);
  const style = (await r.json()) as StyleSpecification;
  style.layers = style.layers.filter((l) => /^(background|water|waterway|landuse_park|landcover_wood|highway_minor|highway_major_inner|highway_motorway_inner|place_(suburb|town|city|city_large))$/.test(l.id));
  for (const l of style.layers) {
    if (l.type === "background") l.paint = { "background-color": LAND };
    else if (l.type === "fill") l.paint = { "fill-color": l.id === "water" ? RIVER : "#17243a" };
    else if (l.type === "line") l.paint = { ...l.paint, "line-color": l.id === "waterway" ? RIVER : "#1f2c41" };
    else if (l.type === "symbol") {
      l.paint = { "text-color": "#8495ad", "text-halo-color": LAND, "text-halo-width": 1.5 };
      l.layout = { ...l.layout, "text-field": ["coalesce", ["get", "name:ko"], ["get", "name"]] };
    }
  }
  return style;
}

export async function createMap(container: HTMLElement, field: SignalField, legs: Leg[], onPick: (id: number | null) => void) {
  const map = new MapLibre({
    container,
    style: await baseStyle(),
    bounds: [[126.8, 37.435], [127.185, 37.692]],
    fitBoundsOptions: { padding: { top: 24, right: 16, bottom: container.clientWidth > 640 ? 110 : 150, left: 16 } },
    hash: "map",
    minZoom: 8.5,
    maxZoom: 18,
    maxBounds: [[126.4, 37.2], [127.6, 37.9]],
    attributionControl: false,
  });
  map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
  const overlay = new MapboxOverlay({
    layers: [],
    pickingRadius: 10,
    getCursor: ({ isDragging, isHovering }) => (isDragging ? "grabbing" : isHovering ? "pointer" : "grab"),
    onClick: (info) => onPick((info.object as Approach | undefined)?.id ?? null),
  });
  map.addControl(overlay);

  let tick = 0;
  let selected: number | null = null;
  let still: (PathLayer<Approach> | ScatterplotLayer<number>)[] = [];
  let top: (PathLayer<Approach> | TextLayer<Arrow>)[] = [];
  let tails = new Float64Array(0), heads = new Float64Array(0), colors = new Uint8Array(0), widths = new Float32Array(0);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  function arrows(leftOf: (approach: number) => State): Arrow[] {
    if (map.getZoom() < ARROW_ZOOM) return [];
    const bounds = map.getBounds(), out: Arrow[] = [];
    field.approaches.forEach((a, i) => {
      if (!bounds.contains(a.path[0])) return;
      const { points } = legs[i], n = points.length;
      // 정지선 직전 점에서 정지선을 향하는 방향. 경도 1도는 위도 1도보다 짧다
      const [x0, y0, x1, y1] = [points[Math.max(0, n - 6)], points[Math.max(1, n - 5)], points[n - 4], points[n - 3]];
      const east = Math.cos((y1 * Math.PI) / 180), dx = (x1 - x0) * east, dy = y1 - y0, size = Math.hypot(dx, dy) || 1;
      const [ux, uy] = [dx / size, dy / size];
      const angle = (Math.atan2(uy, ux) * 180) / Math.PI - 90;
      const place = (side: number): [number, number] => [x1 + (-ux * 6 - uy * side) / (111_320 * east), y1 + (-uy * 6 + ux * side) / 111_320];
      const left = leftOf(i);
      const straight = field.straight[i] as State;
      if (straight) out.push({ text: "↑", position: place(0), angle, state: straight });
      if (left) out.push({ text: "←", position: place(9), angle, state: left });
    });
    return out;
  }
  return {
    map,
    select(id: number | null) { selected = id; },
    /** 보여줄 신호가 없을 때 이전 신호를 지운다. */
    clear() {
      still = [];
      top = [];
      overlay.setProps({ layers: [] });
    },
    /** 신호가 바뀔 때(1초에 한 번) 부른다. */
    signals(leftOf: (approach: number) => State) {
      tick++;
      const { approaches, states } = field;
      const common = { data: approaches, getPath: (a: Approach) => a.path, widthUnits: "meters", capRounded: true, jointRounded: true } as const;
      still = [
          new PathLayer<Approach>({
            ...common,
            id: "signals",
            pickable: true,
            getWidth: 7,
            widthMinPixels: 1.1,
            getColor: (_, { index }) => (states[index] === 1 ? [0, 0, 0, 0] : COLORS[states[index]]),
            updateTriggers: { getColor: tick },
          }),
          // 녹색은 항상 다른 색 위에 더 굵게 그린다
          new PathLayer<Approach>({
            ...common,
            id: "greens",
            getWidth: 7,
            widthMinPixels: 1.3,
            getColor: (_, { index }) => (states[index] === 1 ? COLORS[1] : [0, 0, 0, 0]),
            updateTriggers: { getColor: tick },
          }),
          // 흰 점은 실측으로 표시 중인 교차로
          new ScatterplotLayer<number>({
            id: "measured",
            data: field.measured,
            getPosition: (id) => field.centers.get(id)!,
            getRadius: 9,
            radiusMinPixels: 1.8,
            getFillColor: [232, 238, 246, 255],
          }),
      ];
      top = [
          new TextLayer<Arrow>({
            id: "arrows",
            data: arrows(leftOf),
            characterSet: ARROW_GLYPHS,
            fontFamily: "system-ui, sans-serif",
            fontWeight: 700,
            fontSettings: ARROW_FONT,
            outlineWidth: 3,
            outlineColor: [16, 24, 38, 255],
            getText: (a) => a.text,
            getPosition: (a) => a.position,
            getAngle: (a) => a.angle,
            getSize: 13,
            sizeUnits: "meters",
            sizeMinPixels: 18,
            sizeMaxPixels: 40,
            getColor: (a) => [...(COLORS[a.state].slice(0, 3) as [number, number, number]), 255],
          }),
          new PathLayer<Approach>({
            ...common,
            id: "selected",
            data: selected === null ? [] : approaches.filter((a) => a.id === selected),
            getWidth: 3,
            widthMinPixels: 1,
            getColor: [232, 238, 246, 255],
          }),
      ];
    },
    /** 매 화면마다 부른다. flow가 없으면 신호만 그린다. */
    draw(flow: Flow | null, ahead: number) {
      const n = flow?.count ?? 0;
      if (flow && n) {
        // 매 화면마다 새로 만들지 않도록 넉넉히 잡아 다시 쓴다
        if (heads.length < n * 2) { tails = new Float64Array(n * 3); heads = new Float64Array(n * 3); colors = new Uint8Array(n * 6); widths = new Float32Array(n * 2); }
        flow.positions(ahead, field.straight, tails, heads);
        const zoom = map.getZoom();
        const metersPerPixel = (78_271.5 * Math.cos((37.55 * Math.PI) / 180)) / 2 ** zoom;
        // 가까이서는 빛 자체의 움직임이 보이므로 무늬를 뺀다
        const pulse = calm.matches ? 0 : Math.min(1, Math.max(0, 15.5 - zoom));
        const moved = (performance.now() / 1000) * PULSE_SPEED;
        for (let i = 0; i < n; i++) {
          // 평일 08시에 빛의 절반은 300m, 10%는 1,070m, 1%는 2,000m를 넘는다
          const run = flow.run[i];
          const far = Math.min(1, Math.max(0, run - 200) / 900), white = Math.min(1, Math.max(0, run - 900) / 1100);
          const wave = 0.5 + 0.5 * Math.sin((2 * Math.PI * (flow.along(i) / metersPerPixel - moved)) / PULSE);
          widths[i] = Math.min(7, Math.max(1.4 + far + white, 7 / metersPerPixel));
          colors[4 * i] = 61 + 170 * white;
          colors[4 * i + 1] = 240 + 15 * white;
          colors[4 * i + 2] = 181 + 60 * white;
          colors[4 * i + 3] = (35 + 220 * far) * (1 - pulse * 0.75 * (1 - wave));
        }
      }
      overlay.setProps({
        layers: [
          ...still,
          new LightLayer({
            id: "flow",
            data: { length: n, attributes: { getSourcePosition: { value: tails, size: 2 }, getTargetPosition: { value: heads, size: 2 }, getColor: { value: colors, size: 4 }, getWidth: { value: widths, size: 1 } } },
            widthUnits: "pixels",
          }),
          ...top,
        ],
      });
    },
  };
}
