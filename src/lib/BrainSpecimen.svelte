<script lang="ts">
	// I-145: the open memory engraved as a specimen (brain-specimen.ts), on the pane itself, in the
	// page's own ink and paper. Drawing it reads nothing and changes nothing.
	import {
		drawPlate,
		shapeOf,
		type Ink,
		type SpecimenLink,
		type SpecimenMemory
	} from './brain-specimen';

	let { memory, links, label }: { memory: SpecimenMemory; links: SpecimenLink[]; label: string } =
		$props();

	let canvas = $state<HTMLCanvasElement | null>(null);
	let width = $state(0);
	const shape = $derived(shapeOf(memory, links));

	/** The page's ink and paper, as the theme sets them, for the canvas to engrave with. */
	function inks(el: HTMLElement): Ink {
		const css = getComputedStyle(el);
		const rgb = css.color
			.match(/\d+(\.\d+)?/g)
			?.slice(0, 3)
			.map(Number) ?? [22, 41, 74];
		return {
			ink: rgb as [number, number, number],
			paper: css.getPropertyValue('--paper').trim() || '#fff'
		};
	}

	$effect(() => {
		if (!canvas || !width) return;
		const h = Math.round(Math.min(340, Math.max(220, width * 0.72)));
		const dpr = Math.min(2, window.devicePixelRatio || 1);
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(h * dpr);
		canvas.style.height = `${h}px`;
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, h);
		drawPlate(ctx, shape, width, h, inks(canvas));
	});
</script>

<figure class="specimen" bind:clientWidth={width}>
	<canvas bind:this={canvas} aria-hidden="true"></canvas>
	<figcaption>{label}, drawn as a specimen</figcaption>
</figure>

<style>
	.specimen {
		margin: 4px 0 24px;
		color: var(--ink);
	}
	canvas {
		display: block;
		width: 100%;
	}
	figcaption {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
