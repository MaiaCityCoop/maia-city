<script lang="ts">
	// I-232: the images of a chat message as thumbnails; while one is being written, each can be
	// removed. Stored images are read through blob.url, as the artifact view does.
	import { blobUrl } from './blobs';
	import Icon from './Icon.svelte';
	import type { Attached } from './maia-images';

	let { images = $bindable(), removable = false }: { images: Attached[]; removable?: boolean } =
		$props();
	const remove = (i: number) => (images = images.filter((_, k) => k !== i));
</script>

{#if images.length}
	<div class="images" class:pending={removable}>
		{#each images as img, i (img.hash + i)}
			<figure>
				{#await img.src ?? blobUrl(img.hash)}
					<span class="placeholder" aria-label="Loading image"></span>
				{:then src}
					<img {src} alt="Sent to avenMAIA" />
				{:catch}
					<span class="placeholder" aria-label="Image unavailable"></span>
				{/await}
				{#if removable}
					<button type="button" aria-label="Remove image {i + 1}" onclick={() => remove(i)}>
						<Icon name="x" size={12} />
					</button>
				{/if}
			</figure>
		{/each}
	</div>
{/if}

<style>
	.images {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 0.4rem;
		margin: -0.2rem 0 0.5rem 3rem;
	}
	.images.pending {
		justify-content: flex-start;
		margin: 0;
	}
	figure {
		position: relative;
		margin: 0;
	}
	img,
	.placeholder {
		display: block;
		width: 4.5rem;
		height: 4.5rem;
		object-fit: cover;
		border-radius: var(--radius-sm);
		background: var(--card-2);
	}
	/* I-283: a round x in the thumbnail's corner. */
	button {
		position: absolute;
		top: 0.2rem;
		right: 0.2rem;
		width: 1.4rem;
		height: 1.4rem;
		display: grid;
		place-items: center;
		padding: 0;
		border: 0;
		border-radius: 999px;
		background: var(--card);
		color: var(--text);
		cursor: pointer;
	}
</style>
