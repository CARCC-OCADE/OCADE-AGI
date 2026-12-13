/**
 * Library: the files and images a signed-in user keeps. Reconstructed from
 * `_ssr/library-y2PuqjZr.mjs` (source `src/routes/_authenticated/library.tsx`).
 *
 * The "Pending" loading and error block of the bundle is inlined as plain text here.
 */
import { useState, useRef } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Image as ImageIcon, Search, Trash2, Upload } from "lucide-react";
import { AppShell } from "../../components/AppShell";
import { cn } from "../../lib/cn";
import {
  addLibraryItem,
  deleteLibraryItem,
  listLibraryItems,
  signLibraryItem,
} from "../../lib/library/library.functions";

const LIBRARY_MAX_BYTES = 0x6400000; // 100 MB, same cap as the server

const FILTERS = [
  { id: "all", label: "All" },
  { id: "images", label: "Images" },
  { id: "files", label: "Files" },
] as const;

type FilterId = (typeof FILTERS)[number]["id"];

interface LibraryItem {
  id: string;
  kind: "image" | "file";
  name: string;
  size_bytes: number;
}

export const Route = createFileRoute("/_authenticated/library")({
  head: () => ({ meta: [{ title: "Library — OCADE" }] }),
  component: LibraryPage,
});

function LibraryPage() {
  const [filter, setFilter] = useState<FilterId>("all");
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [fallback, setFallback] = useState<{ name: string; url: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const client = useQueryClient();

  const items = useQuery({
    queryKey: ["library", "items"],
    queryFn: () => listLibraryItems(),
  });

  const refresh = () => client.invalidateQueries({ queryKey: ["library", "items"] });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > LIBRARY_MAX_BYTES) {
        throw new Error("That file is larger than OCADE can keep in your library.");
      }
      const buffer = new Uint8Array(await file.arrayBuffer());
      // Chunked so a 100 MB file does not overflow the argument limit of String.fromCharCode.
      let binary = "";
      for (let at = 0; at < buffer.length; at += 8192) {
        binary += String.fromCharCode(...buffer.subarray(at, at + 8192));
      }
      return addLibraryItem({
        data: {
          name: file.name,
          mime: file.type || "application/octet-stream",
          kind: file.type.startsWith("image/") ? "image" : "file",
          source: "upload",
          contentBase64: btoa(binary),
        },
      });
    },
    onSuccess: () => {
      setProblem(null);
      void refresh();
    },
    onError: (error: Error) => setProblem(error.message),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteLibraryItem({ data: { id } }),
    onSuccess: () => {
      setProblem(null);
      void refresh();
    },
    onError: (error: Error) => setProblem(error.message),
  });

  async function open(item: LibraryItem, download = false) {
    // Open the tab synchronously (inside the click) so the browser does not block it.
    const tab = download ? null : window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const { url } = await signLibraryItem({ data: { id: item.id, download } });
      if (download) {
        const link = document.createElement("a");
        link.href = url;
        link.rel = "noopener noreferrer";
        link.click();
      } else if (tab) {
        tab.location.href = url;
      } else {
        setFallback({ name: item.name, url });
      }
    } catch (error) {
      tab?.close();
      setProblem(error instanceof Error ? error.message : "That could not be opened.");
    }
  }

  const all = (items.data ?? []) as LibraryItem[];
  const visible = all.filter((item) => {
    if (filter !== "all" && (filter === "images") !== (item.kind === "image")) return false;
    return item.name.toLowerCase().includes(query.trim().toLowerCase());
  });

  return (
    <AppShell>
      <div className="mx-auto w-full max-w-3xl px-5 py-8">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-lg font-semibold tracking-tight text-foreground">Library</h1>
          <button
            type="button"
            onClick={() => picker.current?.click()}
            disabled={upload.isPending}
            className="flex h-8 items-center gap-2 rounded-md border border-border px-3 text-sm text-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            <Upload className="h-4 w-4" aria-hidden />
            {upload.isPending ? "Adding…" : "Add"}
          </button>
          <input
            ref={picker}
            type="file"
            className="hidden"
            aria-label="Add a file to your library"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) upload.mutate(file);
            }}
          />
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="flex rounded-md border border-border p-0.5" role="tablist">
            {FILTERS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={filter === entry.id}
                onClick={() => setFilter(entry.id)}
                className={cn(
                  "h-7 rounded px-3 text-sm transition-colors",
                  filter === entry.id
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {entry.label}
              </button>
            ))}
          </div>
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search your library</span>
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              className="h-8 w-full rounded-md border border-border bg-transparent pl-8 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
        </div>

        {problem ? (
          <p className="mt-4 text-[13px] text-foreground" role="alert">
            {problem}
          </p>
        ) : null}

        {fallback ? (
          <p className="mt-4 text-[13px] text-foreground" role="status">
            Your browser kept a new tab from opening.{" "}
            <a
              href={fallback.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setFallback(null)}
              className="underline underline-offset-2"
            >
              Open {fallback.name}
            </a>{" "}
            (this link works for a minute).
          </p>
        ) : null}

        {items.isPending ? (
          <p className="mt-10 text-sm text-muted-foreground">Opening your library…</p>
        ) : items.isError ? (
          <p className="mt-10 text-sm text-muted-foreground">Your library could not be opened just now.</p>
        ) : visible.length === 0 ? (
          <p className="mt-10 text-sm text-muted-foreground">
            {all.length === 0
              ? "Nothing here yet. Files and images you add, and the ones OCADE produces, appear here."
              : "No matches."}
          </p>
        ) : (
          <ul className="mt-6 divide-y divide-border/50 border-y border-border/50">
            {visible.map((item) => (
              <li key={item.id} className="group flex items-center gap-3 py-3">
                {item.kind === "image" ? (
                  <ImageIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                ) : (
                  <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <button
                  type="button"
                  onClick={() => void open(item)}
                  className="min-w-0 flex-1 truncate text-left text-sm text-foreground hover:underline"
                >
                  {item.name}
                </button>
                <span className="shrink-0 text-[13px] text-muted-foreground">{describeSize(item.size_bytes)}</span>
                <button
                  type="button"
                  aria-label={`Download ${item.name}`}
                  onClick={() => void open(item, true)}
                  className={ROW_ACTION}
                >
                  <Download className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${item.name}`}
                  onClick={() => remove.mutate(item.id)}
                  className={ROW_ACTION}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}

const ROW_ACTION =
  "grid h-9 w-9 shrink-0 place-items-center rounded-md text-muted-foreground transition-opacity hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

function describeSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}
