import { useEffect, useMemo, useRef, useState } from "react";
import { Layers, Moon, Search, Sun, Upload } from "lucide-react";
import { CountyMap } from "@/components/atlas/county-map";
import { ImportDialog } from "@/components/atlas/import-dialog";
import { SidePanel } from "@/components/atlas/side-panel";
import { frameOn, placed, STATE_NAME } from "@/lib/atlas/geo";
import { buildLayers, countyLabel } from "@/lib/atlas/join";
import { holdSheet, takeHeld } from "@/lib/atlas/held";
import { useAtlas } from "@/lib/atlas/store";

export function AtlasApp() {
  const hydrate = useAtlas((state) => state.hydrate);
  const addLayers = useAtlas((state) => state.addLayers);
  const mergePlaces = useAtlas((state) => state.mergePlaces);
  const [file, setFile] = useState<File | null>(null);
  const [panel, setPanel] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const on = localStorage.getItem("meridian.theme") === "dark";
    setDark(on);
    document.documentElement.dataset.theme = on ? "dark" : "light";
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.dataset.theme = next ? "dark" : "light";
    localStorage.setItem("meridian.theme", next ? "dark" : "light");
  }

  const hydrated = useAtlas((state) => state.hydrated);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated) return;
    if (useAtlas.getState().layers.some((layer) => layer.id === "customers-sales")) return;
    try {
      if (localStorage.getItem("meridian.customers.v1") === "skip") return;
    } catch {
      /* private mode */
    }
    let cancelled = false;
    void fetch(`${import.meta.env.BASE_URL}customers.json`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled || !Array.isArray(data) || data.length === 0) return;
        if (useAtlas.getState().layers.some((layer) => layer.id === "customers-sales")) return;
        addLayers(data);
        try {
          localStorage.setItem("meridian.customers.v1", "1");
        } catch {
          /* the sheet is still on the map for this visit */
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [hydrated, addLayers]);

  function takeFile(next: File | null) {
    if (!next) return;
    setFile(next);
    setPanel(false);
  }

  return (
    <main
      className="flex h-dvh flex-col overflow-hidden bg-paper text-ink"
      onDragOver={(event) => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        if (![...event.dataTransfer.types].includes("Files")) return;
        event.preventDefault();
        setDragOver(false);
        takeFile(event.dataTransfer.files[0] ?? null);
      }}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <CountySearch />
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={dark ? "Switch to light" : "Switch to dark"}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-line text-ink"
        >
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </button>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex h-11 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-medium text-accent-ink"
        >
          <Upload className="size-4" />
          <span className="hidden sm:inline">Upload</span>
        </button>
        <button
          type="button"
          className="inline-flex size-11 items-center justify-center rounded-lg border border-line md:hidden"
          aria-label="Layers"
          onClick={() => setPanel(true)}
        >
          <Layers className="size-4" />
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(event) => {
            takeFile(event.target.files?.[0] ?? null);
            event.target.value = "";
          }}
        />
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="hidden min-h-0 w-96 shrink-0 flex-col border-r border-line bg-surface md:flex">
          <SidePanel />
        </aside>
        {panel ? (
          <div className="fixed inset-0 z-30 flex min-h-0 flex-col bg-surface md:hidden">
            <div className="flex justify-end border-b border-line px-2">
              <button type="button" className="h-11 px-3 text-sm text-ink" onClick={() => setPanel(false)}>
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1">
              <SidePanel onClose={() => setPanel(false)} />
            </div>
          </div>
        ) : null}
        <div className="relative min-w-0 flex-1">
          <CountyMap />
        </div>
      </div>

      {dragOver ? (
        <div className="pointer-events-none fixed inset-4 z-40 flex items-center justify-center rounded-card border-2 border-dashed border-accent bg-paper/90">
          <p className="font-display text-2xl text-ink">Drop the sheet</p>
        </div>
      ) : null}

      <ImportDialog
        file={file}
        onClose={() => setFile(null)}
        onCommit={(layers, learned) => {
          addLayers(layers);
          if (Object.keys(learned).length > 0) mergePlaces(learned);
          const waiting = takeHeld();
          if (waiting) {
            const places = { ...useAtlas.getState().places, ...learned };
            const result = buildLayers({ ...waiting.draft, activeOnly: true }, waiting.rows, { places });
            if (result.layers.length > 0) {
              addLayers(result.layers);
              if (Object.keys(result.learned).length > 0) mergePlaces(result.learned);
            } else {
              holdSheet(waiting);
            }
          }
          setFile(null);
          setPanel(false);
        }}
        onWait={(draft, rows) => {
          holdSheet({ draft, rows });
          setFile(null);
        }}
      />
    </main>
  );
}

function CountySearch() {
  const select = useAtlas((state) => state.select);
  const setView = useAtlas((state) => state.setView);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const hits = placed.filter((county) => {
      const blob = `${county.name} ${county.state} ${STATE_NAME[county.state] ?? ""} ${county.fips}`.toLowerCase();
      return blob.includes(q);
    });
    hits.sort((a, b) => {
      const ar = a.name.toLowerCase().startsWith(q) ? 0 : 1;
      const br = b.name.toLowerCase().startsWith(q) ? 0 : 1;
      return ar - br || a.name.localeCompare(b.name);
    });
    return hits.slice(0, 7);
  }, [query]);

  return (
    <div className="relative min-w-0 flex-1">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
      <input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          window.setTimeout(() => setOpen(false), 160);
        }}
        placeholder="Find a county"
        aria-label="Find a county"
        className="h-11 w-full rounded-lg border border-line bg-surface pr-3 pl-9 text-sm text-ink outline-none placeholder:text-muted"
      />
      {open && results.length > 0 ? (
        <ul className="absolute top-12 right-0 z-30 w-full min-w-56 overflow-hidden rounded-card border border-line bg-surface shadow-float">
          {results.map((county) => (
            <li key={county.fips}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-paper"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  select(county.fips);
                  setView(frameOn(county.x, county.y));
                  setQuery("");
                  setOpen(false);
                }}
              >
                <span className="truncate text-ink">{countyLabel(county)}</span>
                <span className="text-xs tabular-nums text-muted">{county.fips}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
