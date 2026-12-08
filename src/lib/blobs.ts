// A stored file's address, asked of live (blob.url), and opening it in a new tab: shared by the
// resource chip and the resource view.
import { op } from './intents.svelte';

export const blobUrl = async (hash: string) =>
	(await op<{ url: string }>('blob.url', { hash })).url;

export const openBlob = async (hash: string) =>
	window.open(await blobUrl(hash), '_blank', 'noopener');
