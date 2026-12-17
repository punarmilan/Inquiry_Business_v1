// Recover persisted messages after a reconnect. Socket broadcasts have no replay guarantee.
export async function recoverChatMessages<T extends { _id: string }>(
  known: ReadonlySet<string>,
  load: (cursor?: string) => Promise<{ data: T[]; pagination: { hasMore: boolean; nextCursor: string | null } }>,
  signal: AbortSignal,
): Promise<T[]> {
  const rows = new Map<string, T>(); const cursors = new Set<string>(); let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    if (signal.aborted) return [];
    const response = await load(cursor);
    if (signal.aborted) return [];
    for (const row of response.data) rows.set(row._id, row);
    if (!known.size || response.data.some(row => known.has(row._id)) || !response.pagination.hasMore) return [...rows.values()];
    const next = response.pagination.nextCursor;
    if (!next || cursors.has(next)) throw new Error('Could not recover chat history. Please reopen this conversation.');
    cursors.add(next); cursor = next;
  }
  throw new Error('Chat recovery limit reached. Please reopen this conversation to load history.');
}
