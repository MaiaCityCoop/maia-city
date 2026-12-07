// I-75: where a resource's content lives, the one rule the Resources page and the dashboard count
// by. Since I-50 commits, PRs, branches and paths are not resources; rows of those kinds made
// before point elsewhere and count as links.
export type ResourceGroup = 'file' | 'link' | 'intent';

type Target = { blob_hash?: string | null; url?: string | null; target_id?: string | null };

export function resourceGroup(r: Target): ResourceGroup {
	if (r.blob_hash) return 'file';
	if (r.target_id && !r.url) return 'intent';
	return 'link';
}
