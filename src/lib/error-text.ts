/** What a caught error says, for the page to show. */
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
