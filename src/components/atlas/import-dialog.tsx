import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import {
  anchorTime,
  boughtRecently,
  buildLayers,
  guessColumns,
  guessIdColumn,
  guessOrderColumn,
  guessSalesColumn,
  type JoinDraft,
} from "@/lib/atlas/join";
import { sheetColumns, parseSpreadsheet } from "@/lib/atlas/parse";
import { ensureZips } from "@/lib/atlas/zips";
import { useAtlas } from "@/lib/atlas/store";
import type { DrawMode, TableSheet } from "@/lib/atlas/types";

type Draft = JoinDraft & { sheets: TableSheet[]; sheetIndex: number };

export function ImportDialog({
  file,
  onClose,
  onCommit,
  onWait,
}: {
  file: File | null;
  onClose: () => void;
  onCommit: (layers: ReturnType<typeof buildLayers>["layers"], learned: Record<string, string>) => void;
  onWait: (draft: JoinDraft, rows: Record<string, string>[]) => void;
}) {
  return (
    <Dialog.Root open={file != null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <Dialog.Content className="fixed inset-x-3 top-6 z-50 mx-auto max-h-[calc(100dvh-3rem)] w-full max-w-xl overflow-y-auto rounded-card border border-line bg-surface p-4 shadow-float md:p-5">
          {file ? (
            <ImportForm key={file.name + file.size + file.lastModified} file={file} onCommit={onCommit} onWait={onWait} />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ImportForm({
  file,
  onCommit,
  onWait,
}: {
  file: File;
  onCommit: (layers: ReturnType<typeof buildLayers>["layers"], learned: Record<string, string>) => void;
  onWait: (draft: JoinDraft, rows: Record<string, string>[]) => void;
}) {
  const places = useAtlas((state) => state.places);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(true);
  const [salesCol, setSalesCol] = useState("");

  useEffect(() => {
    let cancelled = false;
    setPending(true);
    void Promise.all([parseSpreadsheet(file), ensureZips()])
      .then(([sheets]) => {
        if (cancelled) return;
        if (sheets.length === 0 || sheets.every((sheet) => sheet.rows.length === 0)) {
          setError("That file has no rows.");
          setPending(false);
          return;
        }
        const next = makeDraft(sheets, file, densestSheet(sheets));
        setSalesCol(guessSalesColumn(sheetColumns(next.sheets[next.sheetIndex]?.rows ?? [])));
        setDraft(next);
        setError(null);
        setPending(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason.message : "Couldn't read that file.");
        setPending(false);
      });
    return () => {
      cancelled = true;
    };
  }, [file]);

  const rows = draft?.sheets[draft.sheetIndex]?.rows ?? [];
  const preview = useMemo(
    () => (draft ? buildLayers(draft, rows, { places }) : null),
    [draft, rows, places],
  );
  const recent = useMemo(() => {
    if (!draft?.orderCol) return rows.length;
    const anchor = anchorTime(rows, draft.orderCol);
    return rows.filter((row) => boughtRecently(row[draft.orderCol] ?? "", anchor)).length;
  }, [draft, rows]);

  function patch(partial: Partial<Draft>) {
    setDraft((current) => (current ? { ...current, ...partial } : current));
  }

  const county = preview?.layers.find((layer) => layer.kind === "counties");
  const counties = county && county.kind === "counties" ? Object.keys(county.values).length : 0;
  const noun = columnsLookLike(rows, "user") ? "users" : columnsLookLike(rows, "customer") ? "accounts" : "rows";
  const unplaced = Boolean(preview && !county && preview.error);

  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <Dialog.Title className="font-display text-2xl text-ink">Read this sheet</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-pretty text-muted">
            Accounts with no purchase in the year before the report stay off the map. The file stays in this browser.
          </Dialog.Description>
        </div>
        <Dialog.Close className="flex size-11 items-center justify-center rounded-lg text-muted" aria-label="Close">
          <X className="size-4" />
        </Dialog.Close>
      </div>

      {pending ? <p className="py-8 text-sm text-muted">Reading the sheet…</p> : null}
      {error && !draft ? <p className="py-6 text-sm text-ink">{error}</p> : null}

      {draft ? (
        <form
          className="mt-5 flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const result = buildLayers(draft, rows, { places });
            if (result.error || result.layers.length === 0) {
              setError(result.error ?? "Nothing on this sheet can be mapped.");
              return;
            }
            onCommit(result.layers, result.learned);
          }}
        >
          <p className="font-display text-3xl tabular-nums text-ink">
            {draft.orderCol ? (
              <>
                {recent.toLocaleString()}
                <span className="ml-2 font-sans text-base text-muted">
                  of {rows.length.toLocaleString()} {noun} bought in the last year
                </span>
              </>
            ) : (
              <>
                {rows.length.toLocaleString()}
                <span className="ml-2 font-sans text-base text-muted">{noun}</span>
              </>
            )}
          </p>
          {county && county.kind === "counties" ? (
            <p className="text-sm text-ink">
              {county.matchedRows.toLocaleString()} of those land in {counties.toLocaleString()} counties.
              {draft.valueCol ? ` Colored by ${draft.valueCol}.` : " Darker counties have more of them."}
            </p>
          ) : (
            <p className="text-sm text-ink">{preview?.error}</p>
          )}

          {unplaced ? (
            <button
              type="button"
              className="h-12 rounded-lg bg-accent text-sm font-medium text-accent-ink"
              onClick={() => onWait(draft, rows)}
            >
              I'll upload the ZIP sheet next
            </button>
          ) : (
            <button type="submit" className="h-12 rounded-lg bg-accent text-sm font-medium text-accent-ink">
              {draft.orderCol && draft.activeOnly ? "Show who bought" : "Show on the map"}
            </button>
          )}

          {draft.orderCol ? (
            <button
              type="button"
              className="self-start text-sm text-muted"
              onClick={() => {
                const next = { ...draft, activeOnly: !draft.activeOnly, name: draft.activeOnly ? file.name.replace(/\.[^.]+$/, "") : "Bought in the last year" };
                const result = buildLayers(next, rows, { places });
                if (result.layers.length === 0) {
                  setDraft(next);
                  setError(result.error);
                  return;
                }
                onCommit(result.layers, result.learned);
              }}
            >
              {draft.activeOnly ? "Show every row instead" : "Only the last year"}
            </button>
          ) : null}

          {salesCol && !unplaced ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => patch({ valueCol: "", agg: "count" })}
                className={draft.valueCol ? "h-10 rounded-lg bg-paper px-3 text-sm text-muted" : "h-10 rounded-lg bg-ink px-3 text-sm text-paper"}
              >
                How many
              </button>
              <button
                type="button"
                onClick={() => patch({ valueCol: salesCol, agg: "sum", name: salesCol })}
                className={draft.valueCol ? "h-10 rounded-lg bg-ink px-3 text-sm text-paper" : "h-10 rounded-lg bg-paper px-3 text-sm text-muted"}
              >
                {salesCol}
              </button>
            </div>
          ) : null}
          {error && draft ? <p className="text-sm text-ink">{error}</p> : null}
        </form>
      ) : null}
    </div>
  );
}

function columnsLookLike(rows: Record<string, string>[], word: string): boolean {
  return Object.keys(rows[0] ?? {}).some((column) => column.toLowerCase().includes(word));
}

function densestSheet(sheets: TableSheet[]): number {
  let best = 0;
  let bestRows = -1;
  sheets.forEach((sheet, index) => {
    const columns = sheetColumns(sheet.rows);
    const guess = guessColumns(columns, sheet.rows);
    const id = guessIdColumn(columns);
    if (!guess.zipCol && !guess.countyCol && !guess.fipsCol && !id) return;
    if (sheet.rows.length > bestRows) {
      best = index;
      bestRows = sheet.rows.length;
    }
  });
  return best;
}

function makeDraft(sheets: TableSheet[], file: File, sheetIndex: number): Draft {
  const sheet = sheets[sheetIndex] ?? sheets[0];
  const rows = sheet?.rows ?? [];
  const columns = sheetColumns(rows);
  const guess = guessColumns(columns, rows);
  const orderCol = guessOrderColumn(columns);
  const users = columns.some((column) => /\buser\b/i.test(column));
  return {
    sheets,
    sheetIndex,
    name: orderCol ? (users ? "Users who bought" : "Accounts that bought") : file.name.replace(/\.[^.]+$/, "") || "Layer",
    fileName: file.name,
    mode: "counties" satisfies DrawMode,
    fipsCol: guess.fipsCol,
    countyCol: guess.countyCol,
    stateCol: guess.stateCol,
    zipCol: guess.zipCol,
    categoryCol: "",
    leaderCol: "",
    valueCol: "",
    agg: "count",
    latCol: guess.latCol,
    lonCol: guess.lonCol,
    labelCol: guess.labelCol,
    pinValueCol: "",
    idCol: guessIdColumn(columns),
    orderCol,
    activeOnly: Boolean(orderCol),
    ramp: "tide",
    pinRamp: "ink",
    classMode: "quantile",
    classes: 7,
  };
}
