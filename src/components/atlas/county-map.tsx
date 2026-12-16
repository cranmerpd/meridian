import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Minus, Plus, Scan } from "lucide-react";
import { buildScale, categoryPalette, colorFor, formatNum, layerColor } from "@/lib/atlas/color";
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
  statePaths,
  unproject,
} from "@/lib/atlas/geo";
import { countyAt, countyShapes, ensureCountyShapes, type CountyShape } from "@/lib/atlas/shapes";
import { countyLabel } from "@/lib/atlas/join";
import { downloadText } from "@/lib/atlas/parse";
import { hasRoster, rosterFor } from "@/lib/atlas/roster";
import { shownPaint, useAtlas } from "@/lib/atlas/store";
import type { AtlasLayer, CountyLayer, Pin, PinLayer } from "@/lib/atlas/types";
import { lookupZip } from "@/lib/atlas/zips";
import { PinMark, colorForName, iconForName } from "@/components/atlas/pin-mark";
import { cn } from "@/lib/cn";

function lightness(color: string): number {
  if (!color.startsWith("#") || color.length < 7) return 0.5;
  const r = Number.parseInt(color.slice(1, 3), 16);
  const g = Number.parseInt(color.slice(3, 5), 16);
  const b = Number.parseInt(color.slice(5, 7), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

type Ring = { color: string; opacity: number; lit: boolean };

const Dots = memo(function Dots({
  fills,
  rings,
  radius,
  zoom,
  fillOpacity,
}: {
  fills: string[];
  rings: Ring[];
  radius: number;
  zoom: number;
  fillOpacity: number;
}) {
  const order = placed
    .map((_, index) => index)
    .sort((a, b) => {
      const fillA = fills[a] ?? "";
      const fillB = fills[b] ?? "";
      const coloredA = fillA.startsWith("#");
      const coloredB = fillB.startsWith("#");
      if (coloredA !== coloredB) return coloredA ? 1 : -1;
      const toneA = coloredA ? lightness(fillA) : rings[a]?.lit ? 0.4 : 0.8;
      const toneB = coloredB ? lightness(fillB) : rings[b]?.lit ? 0.4 : 0.8;
      return toneB - toneA;
    });
  return (
    <g>
      {order.map((index) => {
        const county = placed[index];
        const ring = rings[index];
        if (!county || !ring) return null;
        const dotOpacity = fillOpacity * (ring.lit ? ring.opacity : 1);
        return (
          <g key={county.fips} opacity={dotOpacity}>
            {ring.lit ? (
              <circle cx={county.x} cy={county.y} r={radius * 1.28} fill={ring.color} />
            ) : null}
            <circle
              cx={county.x}
              cy={county.y}
              r={radius}
              fill={fills[index]}
              stroke={ring.lit ? "var(--color-paper)" : ring.color}
              strokeWidth={ring.lit ? Math.max(1.25, radius * zoom * 0.08) : Math.max(1.15, radius * zoom * 0.1)}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
    </g>
  );
});

const CountyShapes = memo(function CountyShapes({
  shapes,
  fills,
  rings,
  opacity,
  selectedFips,
}: {
  shapes: CountyShape[];
  fills: string[];
  rings: Ring[];
  opacity: number;
  selectedFips: string | null;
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
        const fill = index == null ? "var(--color-quiet)" : fills[index];
        return (
          <path
            key={shape.fips}
            d={shape.d}
            fill={fill}
            stroke="var(--color-line)"
            strokeWidth={0.35}
            vectorEffect="non-scaling-stroke"
            opacity={opacity}
          />
        );
      })}
      {shapes.map((shape) => {
        const index = indexOf.get(shape.fips);
        const ring = index == null ? undefined : rings[index];
        if (!ring?.lit) return null;
        return (
          <path
            key={`${shape.fips}-ring`}
            d={shape.d}
            fill="none"
            stroke={ring.color}
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
            opacity={ring.opacity}
          />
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
  const setDotScale = useAtlas((state) => state.setDotScale);
  const setShowStates = useAtlas((state) => state.setShowStates);
  const asCounties = useAtlas((state) => state.asCounties);
  const setAsCounties = useAtlas((state) => state.setAsCounties);
  const [shapeList, setShapeList] = useState<CountyShape[] | null>(null);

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
    if (!paint || !paint.visible) return placed.map(() => "var(--color-quiet)");
    if (paint.colorBy === "category" && paint.categories && gap === "all") {
      const palette = categoryPalette(Object.values(paint.categories));
      return placed.map((county) => {
        const name = paint.categories?.[county.fips];
        return name ? (palette.get(name) ?? "var(--color-quiet)") : "var(--color-quiet)";
      });
    }
    const scale = buildScale(Object.values(shown), paint.mode, paint.classes);
    return placed.map((county) =>
      colorFor(shown[county.fips], scale, paint.ramp, paint.mode, paint.classes),
    );
  }, [paint, shown, gap]);

  const rings = useMemo((): Ring[] => {
    const coverage = layers.filter(
      (layer): layer is CountyLayer => layer.kind === "counties" && Boolean(layer.outline) && layer.visible,
    );
    return placed.map((county) => {
      for (const layer of coverage) {
        if (layer.categories?.[county.fips] || layer.values[county.fips] != null) {
          return { color: layerColor(layer.name, layer.outlineColor), opacity: layer.opacity ?? 1, lit: true };
        }
      }
      return { color: "var(--color-ring)", opacity: 1, lit: false };
    });
  }, [layers]);

  const pinLayers = layers.filter((layer): layer is PinLayer => layer.kind === "pins" && layer.visible);

  const zipDots = useMemo(() => {
    if (!paint || paint.outline || view.k < 2 || !hasRoster(paint.id)) return [];
    const counts = new Map<string, { n: number; lat: number; lon: number }>();
    for (const fips of Object.keys(shown)) {
      for (const line of rosterFor(paint.id, fips) ?? []) {
        if (!line.zip) continue;
        const hit = lookupZip(line.zip);
        if (!hit) continue;
        const slot = counts.get(line.zip) ?? { n: 0, lat: hit.lat, lon: hit.lon };
        slot.n += 1;
        counts.set(line.zip, slot);
      }
    }
    const scale = buildScale(
      [...counts.values()].map((slot) => slot.n),
      paint.mode,
      paint.classes,
    );
    const left = -view.x / view.k;
    const top = -view.y / view.k;
    const right = (MAP_W - view.x) / view.k;
    const bottom = (MAP_H - view.y) / view.k;
    const dots: { zip: string; x: number; y: number; color: string }[] = [];
    for (const [zip, slot] of counts) {
      const point = projectPoint(slot.lon, slot.lat);
      if (!point) continue;
      if (point[0] < left || point[0] > right || point[1] < top || point[1] > bottom) continue;
      dots.push({
        zip,
        x: point[0],
        y: point[1],
        color: colorFor(slot.n, scale, paint.ramp, paint.mode, paint.classes),
      });
    }
    return dots;
  }, [paint, shown, view]);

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
    if (asCounties && shapeList) {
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
        lines.push(`${layer.name} · ${category}`);
        if (detail) lines.push(detail);
        else if (value != null) lines.push(`${formatNum(value)} ${layer.valueLabel.toLowerCase()}`);
      } else if (detail && category) {
        lines.push(
          value == null
            ? `${layer.name} · ${category}`
            : `${layer.name} · ${formatNum(value)} · ${category}`,
        );
        lines.push(detail);
      } else {
        lines.push(value == null ? `${layer.name} · no value` : `${layer.name} · ${formatNum(value)}`);
      }
    }
    return { title: countyLabel(county), lines };
  }

  useEffect(() => {
    setReady(true);
  }, []);

  useEffect(() => {
    if (!asCounties) return;
    let live = true;
    void ensureCountyShapes().then(() => {
      if (live) setShapeList(countyShapes());
    });
    return () => {
      live = false;
    };
  }, [asCounties]);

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
          select(county && county.fips !== selectedFips ? county.fips : null);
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
          {showStates && !(asCounties && shapeList)
            ? statePaths.map((feature) => (
                <path
                  key={feature.usps}
                  d={feature.d}
                  fill="none"
                  stroke="var(--color-guide)"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              ))
            : null}
          {asCounties && shapeList ? (
            <CountyShapes
              shapes={shapeList}
              fills={fills}
              rings={rings}
              opacity={paint?.opacity ?? 1}
              selectedFips={selectedFips}
            />
          ) : (
            <Dots fills={fills} rings={rings} radius={radius} zoom={view.k} fillOpacity={paint?.opacity ?? 1} />
          )}
          {showStates && asCounties && shapeList
            ? statePaths.map((feature) => (
                <path
                  key={feature.usps}
                  d={feature.d}
                  fill="none"
                  stroke="var(--color-guide)"
                  strokeWidth={1.4}
                  vectorEffect="non-scaling-stroke"
                />
              ))
            : null}
          {zipDots.length > 0 ? (
            <g>
              {[...zipDots]
                .sort((a, b) => lightness(b.color) - lightness(a.color))
                .map((dot) => (
                <circle
                  key={dot.zip}
                  cx={dot.x}
                  cy={dot.y}
                  r={4.5 / view.k}
                  fill={dot.color}
                  stroke="#fff"
                  strokeWidth={1 / view.k}
                />
              ))}
            </g>
          ) : null}
          {selected && !(asCounties && shapeList) ? (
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
          <div className="pointer-events-auto flex overflow-hidden rounded-lg border border-line">
            <button
              type="button"
              onClick={() => setAsCounties(false)}
              aria-pressed={!asCounties}
              className={cn("h-9 px-2 text-xs", !asCounties ? "bg-ink text-paper" : "text-muted")}
            >
              Dots
            </button>
            <button
              type="button"
              onClick={() => setAsCounties(true)}
              aria-pressed={asCounties}
              className={cn("h-9 px-2 text-xs", asCounties ? "bg-ink text-paper" : "text-muted")}
            >
              Counties
            </button>
          </div>
          {asCounties ? null : (
          <label className="flex items-center gap-2 text-xs text-muted">
            Dots
            <input
              type="range"
              min={0.65}
              max={1.7}
              step={0.05}
              value={dotScale}
              aria-label="Dot size"
              onChange={(event) => setDotScale(Number(event.target.value))}
              className="h-1 w-20 accent-accent"
            />
          </label>
          )}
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
      className="absolute top-3 left-3 z-10 w-64 rounded-card border border-line bg-surface px-3 py-2 shadow-float"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <p className="font-display text-sm text-ink">{countyLabel(place)}</p>
      <p className="mt-0.5 text-xs text-muted">
        {value == null ? "No rows in the coloring layer" : `${formatNum(value)} ${layer.valueLabel.toLowerCase()}`}
        {market ? ` · ${market}` : inside ? "" : " · outside the markets"}
      </p>
      {gap !== "all" && value != null && ((gap === "inside" && !inside) || (gap === "outside" && inside)) ? (
        <p className="mt-1 text-xs text-muted">Hidden by the market filter.</p>
      ) : null}
      {lines && top.length > 0 ? (
        <ol className="mt-2">
          {top.map((line) => (
            <li key={`${line.name}-${line.zip}`} className="flex justify-between gap-2 text-xs text-ink">
              <span className="min-w-0 truncate">{line.name}</span>
              <span className="shrink-0 tabular-nums text-muted">{line.value == null ? line.zip : formatNum(line.value)}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {lines && lines.length > 5 ? (
        <p className="mt-1 text-xs text-muted">{lines.length - 5} more are in the export.</p>
      ) : null}
      {lines ? (
        <button type="button" onClick={exportCounty} className="mt-2 text-xs text-accent">
          Export {lines.length.toLocaleString()} {lines.length === 1 ? "row" : "rows"}
        </button>
      ) : (
        <p className="mt-2 text-xs text-muted">Upload this sheet again to export the account names.</p>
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
    const rows = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return (
      <div className="pointer-events-none max-h-[28vh] overflow-hidden rounded-card border border-line bg-surface px-3 py-2 shadow-float sm:max-w-80">
        <p className="flex items-center gap-2 truncate text-xs text-muted">
          <span className="size-2.5 shrink-0 rounded-full border-2 bg-transparent" style={{ borderColor: color }} />
          {layer.name}
        </p>
        <p className="mt-1 text-sm text-ink">{Object.keys(layer.values).length.toLocaleString()} counties outlined</p>
        {rows.length > 0 ? (
          <ul className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
            {rows.map(([name, count]) => (
              <li key={name} className="flex items-center gap-2 text-xs text-ink">
                <span className="min-w-0 flex-1 truncate">{name}</span>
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
      {layer.id !== coloring ? <p className="text-xs text-muted">Not coloring the map</p> : null}
      <div
        className="mt-1.5 h-2.5 rounded-full"
        style={{ background: `linear-gradient(90deg, ${legendParts(scale, layer.ramp)})` }}
      />
      <div className="mt-1 flex justify-between text-xs tabular-nums text-ink">
        <span>{formatNum(scale.min)}</span>
        <span>{formatNum(scale.max)}</span>
      </div>
    </div>
  );
}
