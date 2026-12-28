import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, Scan } from "lucide-react";
import { RAMPS, buildScale, categoryPalette, colorFor, formatMeasure, formatNum, layerColor, salesPhrase } from "@/lib/atlas/color";
import { coveredSet, marketName, visibleValues, type Gap } from "@/lib/atlas/gap";
import {
  BASE_RADIUS,
  MAP_H,
  MAP_W,
  byFips,
  clampView,
  nearestCounty,
  placed,
  projectPoint,
  stateLabels,
  unproject,
} from "@/lib/atlas/geo";
import { countyAt, countyBorders, countyShapes, ensureCountyShapes, territoryOutline, type CountyBorders, type CountyShape } from "@/lib/atlas/shapes";
import { leaderShort, marketTeam, type MarketPerson } from "@/lib/atlas/market-team";
import { countyLabel } from "@/lib/atlas/join";
import { downloadText } from "@/lib/atlas/parse";
import { hasRoster, rosterFor } from "@/lib/atlas/roster";
import { shownPaint, useAtlas } from "@/lib/atlas/store";
import type { AtlasLayer, CountyLayer, Pin, PinLayer } from "@/lib/atlas/types";
import { ensureZips, lookupZip } from "@/lib/atlas/zips";
import { PinMark, colorForName, iconForName } from "@/components/atlas/pin-mark";
import { CITIES } from "@/lib/atlas/cities";
import { cn } from "@/lib/cn";

function shapeFill(fill: string | undefined): string {
  if (!fill || !fill.startsWith("#")) return "transparent";
  return fill;
}

function lighten(hex: string, amount: number): string {
  if (!hex.startsWith("#") || hex.length < 7) return hex;
  const channel = (start: number) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16);
    return Math.round(value + (255 - value) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

const CountyShapes = memo(function CountyShapes({
  shapes,
  borders,
  fills,
  outlines,
  opacity,
  selectedFips,
  showStates,
}: {
  shapes: CountyShape[];
  borders: CountyBorders;
  fills: string[];
  outlines: { id: string; d: string; color: string; opacity: number }[];
  opacity: number;
  selectedFips: string | null;
  showStates: boolean;
}) {
  const indexOf = useMemo(() => {
    const map = new Map<string, number>();
    placed.forEach((county, index) => map.set(county.fips, index));
    return map;
  }, []);
  const selected = shapes.find((shape) => shape.fips === selectedFips);
  return (
    <g>
      {shapes.map((shape) => {
        const index = indexOf.get(shape.fips);
        const fill = shapeFill(index == null ? undefined : fills[index]);
        return (
          <path
            key={shape.fips}
            d={shape.d}
            fill={fill}
            stroke="none"
            opacity={fill === "transparent" ? 1 : opacity}
          />
        );
      })}
      <path
        d={borders.lines}
        fill="none"
        stroke="var(--color-county-line)"
        strokeWidth={0.85}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
      <path
        d={borders.coast}
        fill="none"
        stroke="var(--color-state-line)"
        strokeWidth={1.15}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
      {showStates ? (
        <path
          d={borders.states}
          fill="none"
          stroke="var(--color-state-line)"
          strokeWidth={1.15}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      ) : null}
      {outlines.map((outline) => {
        const glow = lighten(outline.color, 0.62);
        return (
          <g key={outline.id} opacity={outline.opacity}>
            <path
              d={outline.d}
              fill="none"
              stroke={glow}
              strokeWidth={4}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d={outline.d}
              fill="none"
              stroke={outline.color}
              strokeWidth={1.7}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
              style={{ filter: `drop-shadow(0 0 1px ${glow}) drop-shadow(0 0 3px ${glow})` }}
            />
          </g>
        );
      })}
      {selected ? (
        <path
          d={selected.d}
          fill="none"
          stroke="var(--color-ink)"
          strokeWidth={2.4}
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
    </g>
  );
});

export function CountyMap() {
  const svgRef = useRef<SVGSVGElement>(null);
  const layers = useAtlas((state) => state.layers);
  const paintId = useAtlas((state) => state.paintId);
  const focusId = useAtlas((state) => state.focusId);
  const showStates = useAtlas((state) => state.showStates);
  const showLabels = useAtlas((state) => state.showLabels);
  const dotScale = useAtlas((state) => state.dotScale);
  const pinScale = useAtlas((state) => state.pinScale);
  const gap = useAtlas((state) => state.gap);
  const setGap = useAtlas((state) => state.setGap);
  const setPinScale = useAtlas((state) => state.setPinScale);
  const selectedFips = useAtlas((state) => state.selectedFips);
  const view = useAtlas((state) => state.view);
  const setView = useAtlas((state) => state.setView);
  const select = useAtlas((state) => state.select);
  const setShowStates = useAtlas((state) => state.setShowStates);
  const notice = useAtlas((state) => state.notice);
  const clearNotice = useAtlas((state) => state.clearNotice);
  const setNotice = useAtlas((state) => state.setNotice);
  const [zipsReady, setZipsReady] = useState(false);
  const [shapeList, setShapeList] = useState<CountyShape[] | null>(null);
  const [borders, setBorders] = useState<CountyBorders | null>(null);

  const [ready, setReady] = useState(false);
  const [tip, setTip] = useState<{ x: number; y: number; title: string; lines: string[] } | null>(
    null,
  );

  const paint = shownPaint(layers, paintId);

  const radius = (BASE_RADIUS * dotScale) / Math.pow(view.k, 0.32);

  const covered = useMemo(() => coveredSet(layers), [layers]);
  const shown = useMemo(() => {
    if (!paint || paint.outline) return paint?.values ?? {};
    return visibleValues(paint, covered, gap);
  }, [paint, covered, gap]);

  const fills = useMemo(() => {
    if (!paint || !paint.visible) return placed.map(() => "transparent");
    if (paint.colorBy === "category" && paint.categories && gap === "all") {
      const palette = categoryPalette(Object.values(paint.categories));
      return placed.map((county) => {
        const name = paint.categories?.[county.fips];
        return name ? (palette.get(name) ?? "transparent") : "transparent";
      });
    }
    const scale = buildScale(Object.values(shown), paint.mode, paint.classes);
    return placed.map((county) => {
      const value = shown[county.fips];
      if (value == null) return "transparent";
      return colorFor(value, scale, paint.ramp, paint.mode, paint.classes);
    });
  }, [paint, shown, gap]);

  const outlines = useMemo(() => {
    if (!shapeList) return [];
    return layers.flatMap((layer) => {
      if (layer.kind !== "counties" || !layer.outline || !layer.visible) return [];
      const d = territoryOutline(
        (fips) => Boolean(layer.categories?.[fips]) || layer.values[fips] != null,
      );
      if (!d) return [];
      return [{ id: layer.id, d, color: layerColor(layer.name, layer.outlineColor), opacity: layer.opacity ?? 1 }];
    });
  }, [layers, shapeList]);

  const pinLayers = layers.filter((layer): layer is PinLayer => layer.kind === "pins" && layer.visible);

  const placeDots = useMemo(() => {
    if (!selectedFips || !paint || paint.outline || !hasRoster(paint.id) || !zipsReady) return [];
    const lines = rosterFor(paint.id, selectedFips) ?? [];
    const home = byFips.get(selectedFips);
    const numbers = lines.flatMap((line) => (line.value == null ? [] : [line.value]));
    const scale = buildScale(numbers, paint.mode, paint.classes);
    const dots: {
      id: string;
      x: number;
      y: number;
      name: string;
      note: string;
      value: number | null;
      color: string;
    }[] = [];
    lines.forEach((line, index) => {
      let hash = index + 1;
      for (let i = 0; i < line.name.length; i++) hash = (hash * 33 + line.name.charCodeAt(i)) >>> 0;
      const angle = ((hash % 360) * Math.PI) / 180;
      const hit = line.zip ? lookupZip(line.zip) : null;
      const point = hit
        ? projectPoint(
            hit.lon + Math.cos(angle) * (lines.length > 1 ? 0.012 + (hash % 6) * 0.004 : 0),
            hit.lat + Math.sin(angle) * (lines.length > 1 ? 0.009 + (hash % 6) * 0.003 : 0),
          )
        : home
          ? [home.x + Math.cos(angle) * 3.2, home.y + Math.sin(angle) * 3.2]
          : null;
      if (!point) return;
      dots.push({
        id: `${line.zip || "county"}-${index}`,
        x: point[0],
        y: point[1],
        name: line.name || "Account",
        note: [line.city, line.zip].filter(Boolean).join(", "),
        value: line.value,
        color:
          line.value == null
            ? RAMPS[paint.ramp].stops[2]!
            : colorFor(line.value, scale, paint.ramp, paint.mode, paint.classes),
      });
    });
    return dots;
  }, [selectedFips, paint, zipsReady]);

  const viewRef = useRef(view);
  viewRef.current = view;
  const drag = useRef<{ px: number; py: number; vx: number; vy: number; moved: boolean } | null>(null);

  function toMap(clientX: number, clientY: number) {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const scale = Math.min(rect.width / MAP_W, rect.height / MAP_H);
    if (scale <= 0) return null;
    const ox = (rect.width - MAP_W * scale) / 2;
    const oy = (rect.height - MAP_H * scale) / 2;
    const vx = (clientX - rect.left - ox) / scale;
    const vy = (clientY - rect.top - oy) / scale;
    const current = viewRef.current;
    return {
      vx,
      vy,
      mx: (vx - current.x) / current.k,
      my: (vy - current.y) / current.k,
      scale,
      rect,
    };
  }

  function pickCounty(mx: number, my: number) {
    if (shapeList) {
      const point = unproject(mx, my);
      if (!point) return null;
      const fips = countyAt(point[0], point[1]);
      return fips ? (byFips.get(fips) ?? null) : null;
    }
    return nearestCounty(mx, my, radius * 1.8);
  }

  function tooltipForCounty(fips: string): { title: string; lines: string[] } | null {
    const county = byFips.get(fips);
    if (!county) return null;
    const lines: string[] = [];
    for (const layer of layers) {
      if (!layer.visible || layer.kind !== "counties") continue;
      const value = layer.values[county.fips];
      const category = layer.categories?.[county.fips];
      const detail = layer.details?.[county.fips];
      if (layer.colorBy === "category" && category) {
        const who = layer.outline ? marketTeam(category)?.leads.map((lead) => lead.name).join(" · ") : "";
        lines.push(who ? `${category} · ${who}` : `${layer.name} · ${category}`);
        if (detail) lines.push(detail);
        else if (value != null && !layer.outline) lines.push(measureLine(layer, value));
      } else if (detail && category) {
        lines.push(
          value == null
            ? `${layer.name} · ${category}`
            : `${measureLine(layer, value)} · ${category}`,
        );
        lines.push(detail);
      } else {
        lines.push(value == null ? `${layer.name} · no value` : measureLine(layer, value));
      }
    }
    return { title: countyLabel(county), lines };
  }

  useEffect(() => {
    setReady(true);
  }, []);

  useEffect(() => {
    let live = true;
    void ensureZips().then(() => {
      if (live) setZipsReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(clearNotice, 6000);
    return () => window.clearTimeout(timer);
  }, [notice, clearNotice]);

  useEffect(() => {
    let live = true;
    void ensureCountyShapes().then(() => {
      if (!live) return;
      setShapeList(countyShapes());
      setBorders(countyBorders());
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const mapped = toMap(event.clientX, event.clientY);
      if (!mapped) return;
      const current = viewRef.current;
      const nextK = Math.min(14, Math.max(1, current.k * (event.deltaY < 0 ? 1.12 : 1 / 1.12)));
      const mx = (mapped.vx - current.x) / current.k;
      const my = (mapped.vy - current.y) / current.k;
      setView(clampView({ k: nextK, x: mapped.vx - nextK * mx, y: mapped.vy - nextK * my }));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [setView, ready]);

  const selected = selectedFips ? byFips.get(selectedFips) : undefined;

  if (!ready) {
    return <div className="h-full min-h-0 w-full bg-field" />;
  }

  return (
    <div className="relative h-full min-h-0 w-full bg-field">
      {notice ? (
        <div
          role="status"
          className="absolute top-3 left-1/2 z-20 max-w-sm -translate-x-1/2 rounded-card border border-line bg-surface px-3 py-2 text-sm text-ink shadow-float"
        >
          {notice}
        </div>
      ) : null}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        className="h-full w-full touch-none"
        role="img"
        aria-label="Continental United States, one dot per county"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          (event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId);
          drag.current = {
            px: event.clientX,
            py: event.clientY,
            vx: viewRef.current.x,
            vy: viewRef.current.y,
            moved: false,
          };
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (active && (event.currentTarget as SVGSVGElement).hasPointerCapture(event.pointerId)) {
            const mapped = toMap(event.clientX, event.clientY);
            const origin = toMap(active.px, active.py);
            if (!mapped || !origin) return;
            const dx = mapped.vx - origin.vx;
            const dy = mapped.vy - origin.vy;
            if (Math.hypot(event.clientX - active.px, event.clientY - active.py) > 4) {
              active.moved = true;
            }
            setView(clampView({ x: active.vx + dx, y: active.vy + dy, k: viewRef.current.k }));
            setTip(null);
            return;
          }
          const mapped = toMap(event.clientX, event.clientY);
          if (!mapped) return;
          const pinHit = (14 * pinScale) / viewRef.current.k;
          let bestPin: { pin: Pin; layer: PinLayer; distance: number } | null = null;
          for (const layer of pinLayers) {
            for (const pin of layer.pins) {
              const distance = Math.hypot(pin.x - mapped.mx, pin.y - mapped.my);
              if (distance < pinHit && (!bestPin || distance < bestPin.distance)) {
                bestPin = { pin, layer, distance };
              }
            }
          }
          const box = (event.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = event.clientX - box.left;
          const y = event.clientY - box.top;
          if (bestPin) {
            const value =
              bestPin.pin.value == null ? null : formatNum(bestPin.pin.value);
            setTip({
              x,
              y,
              title: bestPin.pin.label,
              lines: [
                value ? `${bestPin.layer.name} · ${value}` : bestPin.layer.name,
                bestPin.pin.note ?? `${bestPin.pin.lat.toFixed(3)}, ${bestPin.pin.lon.toFixed(3)}`,
              ],
            });
            return;
          }
          const placeHit = 9 / viewRef.current.k;
          let bestPlace: (typeof placeDots)[number] | null = null;
          let bestPlaceDistance = placeHit;
          for (const dot of placeDots) {
            const distance = Math.hypot(dot.x - mapped.mx, dot.y - mapped.my);
            if (distance < bestPlaceDistance) {
              bestPlace = dot;
              bestPlaceDistance = distance;
            }
          }
          if (bestPlace) {
            const value = bestPlace.value == null ? null : formatMeasure(bestPlace.value, paint?.valueLabel ?? "");
            const phrase = paint ? salesPhrase(paint.valueLabel) : null;
            setTip({
              x,
              y,
              title: bestPlace.name,
              lines: [value ? (phrase ? `${value} ${phrase}` : value) : (paint?.name ?? "Account"), bestPlace.note],
            });
            return;
          }
          const county = pickCounty(mapped.mx, mapped.my);
          if (!county) {
            setTip(null);
            return;
          }
          const next = tooltipForCounty(county.fips);
          if (!next) return;
          setTip({ x, y, ...next });
        }}
        onPointerUp={(event) => {
          const active = drag.current;
          drag.current = null;
          if (!active || active.moved) return;
          const mapped = toMap(event.clientX, event.clientY);
          if (!mapped) return;
          const county = pickCounty(mapped.mx, mapped.my);
          if (!county) return;
          const placeHit = 9 / viewRef.current.k;
          if (placeDots.some((dot) => Math.hypot(dot.x - mapped.mx, dot.y - mapped.my) < placeHit)) return;
          if (county.fips === selectedFips) {
            select(null);
            setView({ x: 0, y: 0, k: 1 });
            return;
          }
          select(county.fips);
          if (paint && !paint.outline && !hasRoster(paint.id)) {
            setNotice("Re-upload this sheet to plot each account. The county totals are saved, the rows were not.");
          }
          const bounds = shapeList?.find((shape) => shape.fips === county.fips)?.bounds;
          if (!bounds) return;
          const [x0, y0, x1, y1] = bounds;
          const w = Math.max(10, x1 - x0);
          const h = Math.max(10, y1 - y0);
          const k = Math.min(12, Math.max(1.6, Math.min(MAP_W / (w * 1.4), MAP_H / (h * 1.4))));
          const cx = (x0 + x1) / 2;
          const cy = (y0 + y1) / 2;
          setView(clampView({ k, x: MAP_W / 2 - cx * k, y: MAP_H / 2 - cy * k }));
        }}
        onPointerLeave={() => setTip(null)}
        onDoubleClick={(event) => {
          const mapped = toMap(event.clientX, event.clientY);
          if (!mapped) return;
          const current = viewRef.current;
          const nextK = Math.min(14, current.k * 1.8);
          setView(
            clampView({
              k: nextK,
              x: mapped.vx - nextK * mapped.mx,
              y: mapped.vy - nextK * mapped.my,
            }),
          );
        }}
      >
        <rect width={MAP_W} height={MAP_H} fill="var(--color-field)" />
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {shapeList && borders ? (
            <CountyShapes
              shapes={shapeList}
              borders={borders}
              fills={fills}
              outlines={outlines}
              opacity={paint?.opacity ?? 1}
              selectedFips={selectedFips}
              showStates={showStates}
            />
          ) : null}
          {placeDots.length > 0 ? (
            <g pointerEvents="none">
              {placeDots.map((dot) => (
                <circle
                  key={dot.id}
                  cx={dot.x}
                  cy={dot.y}
                  r={7 / view.k}
                  fill="var(--color-paper)"
                  stroke={dot.color}
                  strokeWidth={2.6 / view.k}
                />
              ))}
            </g>
          ) : null}
          {selected && !shapeList ? (
            <circle
              cx={selected.x}
              cy={selected.y}
              r={radius * 1.45}
              fill="none"
              stroke="var(--color-ink)"
              strokeWidth={1.6}
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {pinLayers.map((layer) => {
            const color = colorForName(layer.name, layer.pinColor);
            const icon = iconForName(layer.name, layer.icon);
            return (
              <g key={layer.id} opacity={layer.opacity ?? 1}>
                {layer.pins.map((pin) => (
                  <g key={pin.id} transform={`translate(${pin.x} ${pin.y}) scale(${1 / view.k})`}>
                    <PinMark icon={icon} color={color} size={16 * pinScale} />
                  </g>
                ))}
              </g>
            );
          })}
          {showLabels && view.k >= 1.6
            ? stateLabels.map((label) => (
                <g key={label.usps} transform={`translate(${label.x} ${label.y}) scale(${1 / view.k})`}>
                  <text
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="var(--color-ink)"
                    fillOpacity={0.55}
                    fontSize={12}
                    fontFamily="var(--font-sans)"
                    style={{ letterSpacing: "0.14em" }}
                  >
                    {label.usps}
                  </text>
                </g>
              ))
            : null}
          {CITIES.filter((city) => (view.k < 1.8 ? city.rank <= 16 : view.k < 3.4 ? city.rank <= 32 : true)).map(
            (city) => {
              const point = projectPoint(city.lon, city.lat);
              if (!point) return null;
              return (
                <g
                  key={city.name}
                  transform={`translate(${point[0]} ${point[1]}) scale(${1 / view.k})`}
                  pointerEvents="none"
                >
                  <circle r={1.5} fill="var(--color-ink)" fillOpacity={0.4} />
                  <text
                    x={4.5}
                    y={0.4}
                    fill="var(--color-ink)"
                    fillOpacity={0.58}
                    fontSize={city.rank <= 16 ? 9 : 8}
                    fontFamily="var(--font-sans)"
                    dominantBaseline="middle"
                    stroke="var(--color-field)"
                    strokeWidth={2.4}
                    paintOrder="stroke"
                  >
                    {city.name}
                  </text>
                </g>
              );
            },
          )}
        </g>
      </svg>

      {tip ? (
        <div
          className="pointer-events-none absolute z-10 max-w-64 rounded-card border border-line bg-surface px-3 py-2 shadow-float"
          style={{
            left: Math.min(tip.x + 14, (svgRef.current?.clientWidth ?? 320) - 200),
            top: Math.max(8, tip.y - 18),
          }}
        >
          <p className="font-display text-sm leading-snug text-ink">{tip.title}</p>
          {tip.lines.map((line) => (
            <p key={line} className="mt-0.5 text-xs leading-snug text-muted">
              {line}
            </p>
          ))}
        </div>
      ) : null}

      {selected ? (
        <CountyBrief
          fips={selected.fips}
          layer={paint}
          market={marketName(layers, selected.fips)}
          gap={gap}
          inside={covered.has(selected.fips)}
        />
      ) : null}

      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-stretch gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <GapSwitch gap={gap} setGap={setGap} enabled={covered.size > 0} />
          <LayerReadout
            layer={layers.find((layer) => layer.id === focusId) ?? paint}
            coloring={paint?.id ?? null}
            gap={gap}
            values={shown}
          />
        </div>
        <div className="pointer-events-auto flex items-center gap-2 self-end rounded-card border border-line bg-surface px-3 py-2 shadow-float">
          <label className="flex items-center gap-2 text-xs text-muted">
            Pins
            <input
              type="range"
              min={0.55}
              max={1.8}
              step={0.05}
              value={pinScale}
              aria-label="Pin size"
              onChange={(event) => setPinScale(Number(event.target.value))}
              className="h-1 w-20 accent-accent"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowStates(!showStates)}
            className={cn(
              "h-9 rounded-lg px-2 text-xs",
              showStates ? "bg-ink text-paper" : "text-muted",
            )}
            aria-pressed={showStates}
          >
            Guides
          </button>
        </div>
      </div>

      <div className="absolute top-3 right-3 flex flex-col gap-1">
        <MapButton label="Zoom in" onClick={() => setView(clampView({ ...view, k: view.k * 1.3 }))}>
          <Plus className="size-4" />
        </MapButton>
        <MapButton label="Zoom out" onClick={() => setView(clampView({ ...view, k: view.k / 1.3 }))}>
          <Minus className="size-4" />
        </MapButton>
        <MapButton label="Fit the map" onClick={() => setView({ x: 0, y: 0, k: 1 })}>
          <Scan className="size-4" />
        </MapButton>
      </div>
    </div>
  );
}

function GapSwitch({
  gap,
  setGap,
  enabled,
}: {
  gap: Gap;
  setGap: (gap: Gap) => void;
  enabled: boolean;
}) {
  const options: { id: Gap; label: string }[] = [
    { id: "all", label: "Everywhere" },
    { id: "inside", label: "Inside markets" },
    { id: "outside", label: "Outside markets" },
  ];
  return (
    <div className="pointer-events-auto flex w-fit overflow-hidden rounded-card border border-line bg-surface shadow-float">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={!enabled && option.id !== "all"}
          aria-pressed={gap === option.id}
          onClick={() => setGap(option.id)}
          className={cn(
            "h-9 px-2.5 text-xs disabled:opacity-40",
            gap === option.id ? "bg-ink text-paper" : "text-muted",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function measureLine(layer: CountyLayer, value: number): string {
  const shown = formatMeasure(value, layer.valueLabel);
  const phrase = salesPhrase(layer.valueLabel);
  return phrase ? `${shown} ${phrase}` : `${layer.name} · ${shown}`;
}

const MARKET_LABEL: Record<string, string> = {
  LA: "Los Angeles",
  Philly: "Philadelphia",
};

function marketLabel(name: string): string {
  return MARKET_LABEL[name] ?? name;
}

function prettyAccount(name: string): string {
  if (name !== name.toUpperCase()) return name;
  const keep = new Set(["umc", "usa", "llc", "inc", "sda", "bc", "st"]);
  const small = new Set(["of", "the", "and", "de", "da"]);
  return name.toLowerCase().replace(/\b[a-z0-9']+\b/g, (word) => {
    if (keep.has(word)) return word.toUpperCase();
    if (small.has(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1);
  });
}

function roleGroups(people: MarketPerson[]): { role: string; names: string[] }[] {
  const order: string[] = [];
  const names = new Map<string, string[]>();
  for (const person of people) {
    const role = person.role || "Team";
    const list = names.get(role);
    if (list) list.push(person.name);
    else {
      names.set(role, [person.name]);
      order.push(role);
    }
  }
  return order.map((role) => ({ role, names: names.get(role)! }));
}

function CountyBrief({
  fips,
  layer,
  market,
  gap,
  inside,
}: {
  fips: string;
  layer: CountyLayer | undefined;
  market: string | null;
  gap: Gap;
  inside: boolean;
}) {
  const county = byFips.get(fips);
  if (!county || !layer || layer.outline) return null;
  const place = county;
  const lines = rosterFor(layer.id, fips);
  const ranked = [...(lines ?? [])].sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || a.name.localeCompare(b.name));
  const top = ranked.slice(0, 5);
  const value = layer.values[fips];
  const team = marketTeam(market);
  function exportCounty() {
    if (!lines) return;
    const body = ["name,city,zip,value"];
    for (const line of ranked) {
      body.push(
        `"${line.name.replaceAll('"', '""')}","${line.city.replaceAll('"', '""')}",${line.zip},${line.value ?? ""}`,
      );
    }
    const slug = `${countyLabel(place)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    downloadText(`${slug || "county"}.csv`, body.join("\n"));
  }
  return (
    <div
      className="absolute top-3 left-3 z-10 max-h-[min(34rem,calc(100%-1.5rem))] w-[min(20rem,calc(100%-1.5rem))] overflow-y-auto rounded-card border border-line bg-surface px-3 py-3 shadow-float"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <p className="font-display text-base leading-tight text-ink">{countyLabel(place)}</p>
      <p className="mt-0.5 text-xs text-muted">
        {market ? `${marketLabel(market)} market` : inside ? "Inside a market" : "Outside the markets"}
      </p>
      {team ? (
        <div className="mt-3 border-t border-line pt-2">
          <p className="text-[11px] tracking-wide text-muted uppercase">Who covers it</p>
          {team.note ? <p className="mt-1 text-xs text-muted">{team.note}</p> : null}
          <div className="mt-2 space-y-3">
            {team.leads.map((lead) => (
              <div key={lead.name}>
                <p className="text-sm text-ink">
                  {lead.email ? (
                    <a href={`mailto:${lead.email}`} className="text-ink">
                      {lead.name}
                    </a>
                  ) : (
                    lead.name
                  )}
                </p>
                <p className="text-xs text-muted">{lead.missing ? "Not on the current roster" : lead.role}</p>
                {roleGroups(lead.team).map((group) => (
                  <div key={group.role} className="mt-1.5">
                    <p className="text-[11px] text-muted">{group.role}</p>
                    {group.names.map((name) => (
                      <p key={name} className="text-xs text-ink">
                        {name}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {gap !== "all" && value != null && ((gap === "inside" && !inside) || (gap === "outside" && inside)) ? (
        <p className="mt-2 text-xs text-muted">Hidden by the market filter.</p>
      ) : null}
      {value != null || (lines && top.length > 0) ? (
        <div className="mt-3 border-t border-line pt-2">
          <p className="text-[11px] tracking-wide text-muted uppercase">{layer.name}</p>
          {value != null ? (
            <p className="mt-1 text-sm tabular-nums text-ink">{formatMeasure(value, layer.valueLabel)}</p>
          ) : null}
          <p className="text-xs text-muted">
            {salesPhrase(layer.valueLabel) ?? layer.valueLabel}
            {lines ? ` · ${lines.length} ${lines.length === 1 ? "account" : "accounts"}` : ""}
          </p>
          {lines && top.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {top.map((line) => (
                <li key={`${line.name}-${line.zip}`} className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="min-w-0 text-ink">{prettyAccount(line.name)}</span>
                  <span className="shrink-0 tabular-nums text-muted">
                    {line.value == null ? line.zip : formatMeasure(line.value, layer.valueLabel)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {lines && lines.length > 5 ? (
            <p className="mt-1 text-xs text-muted">{lines.length - 5} more accounts are on the map.</p>
          ) : null}
          {lines ? (
            <button type="button" onClick={exportCounty} className="mt-2 text-xs text-accent">
              Export {lines.length.toLocaleString()} {lines.length === 1 ? "account" : "accounts"}
            </button>
          ) : null}
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted">No accounts from {layer.name} in this county.</p>
      )}
    </div>
  );
}

function legendParts(scale: { min: number; max: number }, ramp: CountyLayer["ramp"]): string {
  const steps = 12;
  const parts: string[] = [];
  for (let index = 0; index < steps; index += 1) {
    const value = scale.min + ((scale.max - scale.min) * index) / Math.max(1, steps - 1);
    const color = colorFor(value, { ...scale, breaks: [] }, ramp, "continuous", 5);
    const start = (index / steps) * 100;
    const end = ((index + 1) / steps) * 100;
    parts.push(`${color} ${start}%`, `${color} ${end}%`);
  }
  return parts.join(", ");
}

function MapButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex size-11 items-center justify-center rounded-card border border-line bg-surface text-ink shadow-float"
    >
      {children}
    </button>
  );
}

function LayerReadout({
  layer,
  coloring,
  gap,
  values,
}: {
  layer: AtlasLayer | undefined;
  coloring: string | null;
  gap: Gap;
  values: Record<string, number>;
}) {
  if (!layer) {
    return (
      <div className="pointer-events-none rounded-card border border-line bg-surface px-3 py-2 text-xs text-muted shadow-float">
        Select a layer to read it.
      </div>
    );
  }
  if (layer.kind === "pins") {
    const color = colorForName(layer.name, layer.pinColor);
    return (
      <div className="pointer-events-none rounded-card border border-line bg-surface px-3 py-2 shadow-float">
        <p className="truncate text-xs text-muted">{layer.name}</p>
        <p className="mt-1 flex items-center gap-2 text-sm text-ink">
          <span className="size-2.5 rounded-full" style={{ background: color }} />
          {layer.pins.length.toLocaleString()} pins
        </p>
      </div>
    );
  }
  if (layer.outline) {
    const color = layerColor(layer.name, layer.outlineColor);
    const counts = new Map<string, number>();
    for (const name of Object.values(layer.categories ?? {})) counts.set(name, (counts.get(name) ?? 0) + 1);
    const rows = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    return (
      <div className="pointer-events-none rounded-card border border-line bg-surface px-3 py-2 shadow-float sm:max-w-80">
        <p className="flex items-center gap-2 truncate text-xs text-muted">
          <span className="size-2.5 shrink-0 rounded-full border-2 bg-transparent" style={{ borderColor: color }} />
          {layer.name}
        </p>
        <p className="mt-1 text-sm text-ink">{Object.keys(layer.values).length.toLocaleString()} counties</p>
        {rows.length > 0 ? (
          <ul className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
            {rows.map(([name, count]) => (
                <li key={name} className="flex items-baseline gap-2 text-xs text-ink">
                  <span className="min-w-0 flex-1 truncate">
                    {name}
                    {leaderShort(name) ? <span className="text-muted"> · {leaderShort(name)}</span> : null}
                  </span>
                  <span className="tabular-nums text-muted">{count}</span>
                </li>
              ))}
          </ul>
        ) : null}
      </div>
    );
  }
  const numbers = layer.id === coloring ? values : layer.values;
  const scale = buildScale(Object.values(numbers), layer.mode, layer.classes);
  return (
    <div className="pointer-events-none max-w-56 rounded-card border border-line bg-surface px-3 py-2 shadow-float">
      <p className="truncate text-xs text-muted">{layer.name}</p>
      {gap === "inside" ? <p className="text-xs text-muted">Inside the markets</p> : null}
      {gap === "outside" ? <p className="text-xs text-muted">Outside the markets</p> : null}
      <div
        className="mt-1.5 h-2.5 rounded-full"
        style={{ background: `linear-gradient(90deg, ${legendParts(scale, layer.ramp)})` }}
      />
      <div className="mt-1 flex justify-between text-xs tabular-nums text-ink">
        <span>{formatMeasure(scale.min, layer.valueLabel)}</span>
        <span>{formatMeasure(scale.max, layer.valueLabel)}</span>
      </div>
    </div>
  );
}
