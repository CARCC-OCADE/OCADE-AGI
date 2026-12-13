/** Rows per request while walking a list that has to be complete. */
const PAGE_ROWS = 500;

/**
 * Enough pages for any real account, and a bounded mistake rather than a tab that grows until
 * the browser kills it if a server keeps answering in full.
 */
const MAX_PAGES = 200;

/**
 * Read every row a query matches, in pages.
 *
 * `build` is handed an inclusive row range and returns the PostgREST promise for it, that is
 * `.range(from, to)` on an otherwise-complete query. Range paging rather than keyset because
 * these callers order by `created_at`, which is not unique, so there is no key to seek on.
 */
export async function readAllPages<T>(
  build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let page = 0; page <= MAX_PAGES; page += 1) {
    const from = page * PAGE_ROWS;
    const { data, error } = await build(from, from + PAGE_ROWS - 1);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    if (page === MAX_PAGES && rows.length > 0) break;
    out.push(...rows);
    if (rows.length < PAGE_ROWS) return out;
  }
  throw new Error(`This list is larger than ${MAX_PAGES * PAGE_ROWS} rows, which is past what one request can serve.`);
}
