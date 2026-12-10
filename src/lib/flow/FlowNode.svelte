<script lang="ts" module>
	import type { IconName } from '../Icon.svelte';
	import type { NodeType } from './graph';

	/** One node vocabulary for every flow: what each type is called and the icon it carries. */
	export const TYPES: Record<NodeType, { label: string; icon: IconName }> = {
		trigger: { label: 'Trigger', icon: 'bolt' },
		actor: { label: 'Actor', icon: 'frame' },
		state: { label: 'State', icon: 'node' },
		operation: { label: 'Operation', icon: 'diamond' },
		outbox: { label: 'Outbox', icon: 'tray' },
		adapter: { label: 'Adapter', icon: 'plug' }
	};
</script>

<script lang="ts">
	// I-317: one node of the flow canvas, drawn by its type: a trigger with its source, an actor's
	// frame, a state with its numbers, the operation, the outbox and an adapter. A tap opens it in
	// the inspector; a lit node is on the picked route, the node where it rests pulses with why.
	import Icon from '../Icon.svelte';
	import type { FlowNode } from './graph';

	let {
		node: n,
		lit,
		here,
		why,
		selected,
		onpick
	}: {
		node: FlowNode;
		lit: boolean;
		here: boolean;
		why: string | undefined;
		selected: boolean;
		onpick: () => void;
	} = $props();
</script>

<button
	type="button"
	class="node {n.type}"
	class:lit
	class:here
	class:selected
	class:initial={n.initial}
	data-source={n.source}
	style:left="{n.x}px"
	style:top="{n.y}px"
	style:width="{n.w}px"
	style:height="{n.h}px"
	aria-pressed={selected}
	aria-label={`${TYPES[n.type].label} ${n.name}${n.kind && n.type !== 'actor' ? ` of ${n.kind}` : ''}`}
	onclick={onpick}
>
	<span class="head">
		<span class="mark"><Icon name={TYPES[n.type].icon} size={15} /></span>
		<span class="type">{n.type === 'actor' ? 'Actor' : TYPES[n.type].label}</span>
		<strong>{n.name}</strong>
	</span>
	{#if why}
		<span class="why">{why}</span>
	{:else if n.stats}
		<span class="sub">
			{n.stats.instances} in it{#if n.stats.waiting}
				&nbsp;· {n.stats.waiting} waiting
			{/if}{#if n.stats.failed}
				&nbsp;·
				<span class="bad">{n.stats.failed} failed</span>
			{/if}
		</span>
	{:else if n.sub}
		<span class="sub">{n.sub}</span>
	{/if}
</button>

<style>
	.node {
		--tone: var(--navy);
		position: absolute;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 0.15rem;
		padding: 0.35rem 0.6rem;
		border: 1.5px solid color-mix(in srgb, var(--tone) 45%, var(--line));
		border-radius: var(--radius-sm);
		background: var(--card-2);
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		text-align: left;
		cursor: pointer;
		overflow: hidden;
	}
	.head {
		display: flex;
		align-items: center;
		gap: 0.35rem;
		min-width: 0;
	}
	.mark {
		display: flex;
		flex: none;
		color: var(--tone);
	}
	.type {
		flex: none;
		color: var(--tone);
		font-size: var(--text-xs);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: var(--tracking-label);
	}
	strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--mono);
		font-size: var(--text-xs);
	}
	.sub,
	.why {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--muted);
		font-size: var(--text-xs);
	}
	.why {
		color: var(--amber-dark);
	}
	.bad {
		color: var(--red);
	}
	/* Each type its own shape and tone. */
	.trigger {
		--tone: var(--coral);
		border-radius: var(--radius) var(--radius-sm) var(--radius-sm) var(--radius);
		padding-left: 0.9rem;
	}
	.trigger[data-source='schedule'] {
		--tone: var(--ember);
	}
	.actor {
		justify-content: flex-start;
		padding-top: 0.55rem;
		border-style: solid;
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--navy) 5%, var(--card));
	}
	.actor .sub {
		white-space: nowrap;
	}
	.state.initial {
		border-style: dashed;
	}
	.operation {
		--tone: var(--ember);
		border-left-width: 5px;
	}
	.outbox {
		--tone: var(--muted);
		border-style: dashed;
		background: var(--card);
	}
	.adapter {
		--tone: var(--green);
		border-radius: var(--radius-sm) var(--radius) var(--radius) var(--radius-sm);
	}
	.lit {
		border-color: var(--amber);
		background: color-mix(in srgb, var(--amber) 14%, var(--card-2));
	}
	.actor.lit {
		background: color-mix(in srgb, var(--amber) 6%, var(--card));
	}
	.selected {
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--navy) 35%, transparent);
	}
	.here {
		animation: pulse 1.6s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			box-shadow: 0 0 0 6px color-mix(in srgb, var(--amber) 45%, transparent);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.here {
			animation: none;
			box-shadow: 0 0 0 4px color-mix(in srgb, var(--amber) 55%, transparent);
		}
	}
</style>
