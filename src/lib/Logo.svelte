<script lang="ts">
	// The one logo (I-82): the singularity from the landing page. Never redrawn.
	import singularity from './assets/singularity.svg';

	let { size, class: cls = '' }: { size: number | string; class?: string } = $props();
	const side = $derived(typeof size === 'number' ? `${size}px` : size);
</script>

<img src={singularity} alt="" class={cls} style:width={side} style:height={side} />

<style>
	img {
		display: block;
		flex: none;
	}
</style>
