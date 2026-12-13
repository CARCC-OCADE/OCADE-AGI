/**
 * Library server functions. Reconstructed from `_ssr/library.functions-D5R9imKW.mjs`
 * (source `src/lib/library/library.functions.ts`).
 *
 * Every function runs as the caller (`requireSession`), so row level security and the
 * `library` storage policies decide what they can touch. The bundle's delete paths call a
 * tombstone sweep (`tombstones.server`) that uses the service role; that module is NOT
 * reconstructed, so the sweep is omitted here and the deletes report only what they did.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSession } from "../security/session-guard";
import { imageMediaType, isMediaType } from "../media-type";
import { readAllPages } from "../supabase/read-all";

const COLUMNS = "id, kind, source, name, mime, size_bytes, storage_path, conversation_id, created_at";
const LIBRARY_MAX_BYTES = 0x6400000; // 100 MB
const MAX_BASE64_LENGTH = Math.ceil(LIBRARY_MAX_BYTES / 3) * 4 + 4;
const uuid = z.string().uuid();

/** One row of `ocade_library_items` as the list and add functions return it. */
export interface LibraryItemRow {
  id: string;
  kind: "image" | "file";
  source: "upload" | "generated";
  name: string;
  mime: string;
  size_bytes: number;
  storage_path: string;
  conversation_id: string | null;
  created_at: string;
}

export const listLibraryItems = createServerFn({ method: "GET" })
  .middleware([requireSession])
  .handler(async ({ context }) => {
    try {
      return await readAllPages<LibraryItemRow>((from, to) =>
        context.supabase
          .from("ocade_library_items")
          .select(COLUMNS)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      );
    } catch (error) {
      throw new Error(`Your library could not be read: ${error instanceof Error ? error.message : "unknown"}`);
    }
  });

export const addLibraryItem = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .validator(
    z
      .object({
        name: z.string().trim().min(1).max(300),
        mime: z.string().trim().min(1).max(200).refine(isMediaType, "That file type is not valid."),
        kind: z.enum(["image", "file"]),
        source: z.enum(["upload", "generated"]).default("upload"),
        conversationId: uuid.nullish(),
        contentBase64: z.string().min(1).max(MAX_BASE64_LENGTH),
      })
      .parse,
  )
  .handler(async ({ data, context }) => {
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.from(atob(data.contentBase64), (character) => character.charCodeAt(0));
    } catch {
      throw new Error("That file could not be read.");
    }
    if (bytes.byteLength > LIBRARY_MAX_BYTES) {
      throw new Error("That file is larger than OCADE can keep in your library.");
    }

    // The bytes decide whether this is an image, not the claimed type.
    const signature = imageMediaType(bytes.subarray(0, 12));
    const kind = data.kind === "image" && signature ? "image" : "file";
    const storedType = signature && kind === "image" ? signature : "application/octet-stream";

    const id = crypto.randomUUID();
    const storagePath = `${context.userId}/${id}`;
    const { data: row, error } = await context.supabase
      .from("ocade_library_items")
      .insert({
        id,
        user_id: context.userId,
        kind,
        source: data.source,
        name: data.name,
        mime: data.mime,
        size_bytes: bytes.byteLength,
        storage_path: storagePath,
        conversation_id: data.conversationId ?? null,
      })
      .select(COLUMNS)
      .single();
    if (error || !row) throw new Error(`That could not be saved: ${error?.message ?? "no row"}`);

    const upload = await context.supabase.storage.from("library").upload(storagePath, bytes, {
      contentType: storedType,
      upsert: false,
    });
    if (upload.error) {
      // Roll the row back so the Library never lists a file that is not there.
      const undone = await context.supabase.from("ocade_library_items").delete().eq("id", id);
      throw new Error(
        undone.error
          ? `That could not be saved, and its empty entry "${data.name}" is still listed in your Library: delete it there.`
          : `That could not be saved: ${upload.error.message}`,
      );
    }
    return row;
  });

export const signLibraryItem = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .validator(z.object({ id: uuid, download: z.boolean().optional() }).parse)
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("ocade_library_items")
      .select("storage_path, name")
      .eq("id", data.id)
      .single();
    if (error || !row) throw new Error("That item is not in your library.");

    const signed = await context.supabase.storage
      .from("library")
      .createSignedUrl(row.storage_path, 60, data.download ? { download: row.name } : undefined);
    if (signed.error || !signed.data) {
      throw new Error(`That link could not be created: ${signed.error?.message ?? "no url"}`);
    }
    return { url: signed.data.signedUrl };
  });

export const deleteLibraryItem = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .validator(z.object({ id: uuid }).parse)
  .handler(async ({ data, context }) => {
    const { error, count } = await context.supabase
      .from("ocade_library_items")
      .delete({ count: "exact" })
      .eq("id", data.id);
    if (error) throw new Error(`That could not be deleted: ${error.message}`);
    if (!count) throw new Error("That item is not in your library.");
    return { ok: true as const };
  });

export const deleteAllLibraryItems = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .handler(async ({ context }) => {
    const { data: removed, error } = await context.supabase.rpc("ocade_delete_all_library_items");
    if (error) throw new Error(`Your library could not be emptied: ${error.message}`);
    return { removed: Number(removed ?? 0) };
  });
