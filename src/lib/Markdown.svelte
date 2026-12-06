<script lang="ts">
	import { Marked } from 'marked';

	let { text }: { text: string } = $props();

	// Agents write this Markdown: raw HTML in it is shown as text, never run.
	const md = new Marked({ gfm: true, breaks: false });
	md.use({
		renderer: {
			html: ({ text }) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		},
		walkTokens(token) {
			if (token.type === 'link' && !/^https?:\/\//.test(token.href)) token.href = '#';
		}
	});
	const html = $derived(md.parse(text, { async: false }) as string);
</script>

<div class="md">{@html html}</div>

<style>
	.md {
		line-height: 1.6;
		color: var(--text);
	}
	.md :global(h1),
	.md :global(h2) {
		font-size: 1.6rem;
		margin: 1.4rem 0 0.5rem;
	}
	.md :global(h3) {
		font-size: 1.05rem;
		margin: 1.2rem 0 0.4rem;
	}
	.md :global(:first-child) {
		margin-top: 0;
	}
	.md :global(p),
	.md :global(ul),
	.md :global(ol) {
		margin: 0 0 0.8rem;
	}
	.md :global(code) {
		font-size: 0.88em;
		background: var(--bg);
		padding: 0.1rem 0.35rem;
		border-radius: 6px;
	}
	.md :global(table) {
		border-collapse: collapse;
		width: 100%;
		margin: 0.6rem 0 1rem;
		font-size: 0.92rem;
	}
	.md :global(th),
	.md :global(td) {
		text-align: left;
		padding: 0.5rem 0.6rem;
		border-bottom: 1px solid var(--line);
		vertical-align: top;
	}
	.md :global(th) {
		font-size: 0.72rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--muted);
		font-weight: 500;
	}
</style>
