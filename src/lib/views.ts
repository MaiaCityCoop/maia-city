// I-139: views renamed since; an old link names the old view and lands on the new one. Kept apart
// from the views themselves so the page loads it without loading them.
const RENAMED: Record<string, string> = {
	content: 'stories',
	resources: 'artifacts',
	automations: 'flows'
};

/** The view a ?v= value means today. */
export function canonicalView(v: string): string {
	return RENAMED[v] ?? v;
}
