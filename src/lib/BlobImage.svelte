<script lang="ts">
	// I-284: one stored image (a thumbnail or the original), read the one way blobs are read
	// (blob.url): a link handed in is tried first; when it fails (expired) a fresh one is asked for
	// once; then the fallback shows, never a broken image.
	import type { Snippet } from 'svelte';
	import { nextSrc } from './blob-src';
	import { blobUrl } from './blobs';

	let {
		hash,
		url = null,
		alt,
		class: cls = '',
		loading = 'eager',
		fallback
	}: {
		hash: string;
		url?: string | null;
		alt: string;
		class?: string;
		loading?: 'eager' | 'lazy';
		/** What shows while there is no picture yet, or none could be loaded. */
		fallback?: Snippet;
	} = $props();

	let src = $state<string | null>(null);
	let failures = $state(0);
	let failed = $state(false);

	const next = async () => {
		const got = await nextSrc(hash, failures, blobUrl);
		if (got) src = got;
		else failed = true;
	};

	$effect(() => {
		failures = 0;
		failed = false;
		src = url;
		if (!url) {
			failures = 1;
			void next();
		}
	});

	const broke = () => {
		failures++;
		src = null;
		void next();
	};
</script>

{#if src && !failed}
	<img {src} {alt} class={cls} {loading} onerror={broke} />
{:else if fallback}
	{@render fallback()}
{/if}
