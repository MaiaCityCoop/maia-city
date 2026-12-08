// I-116: the first-load gate counts the scripts a page preloads, not the ones it fetches later.
import { expect, test } from 'bun:test';
import { firstLoad } from '../scripts/first-load';

test('the scripts named as modulepreload, once each, whatever the attribute order', () => {
	const html = `
		<link href="./_app/immutable/entry/start.a.js" rel="modulepreload">
		<link rel="modulepreload" href="/_app/immutable/nodes/2.b.js">
		<link rel="modulepreload" href="./_app/immutable/entry/start.a.js">
		<link rel="stylesheet" href="./_app/immutable/assets/0.c.css">
		<link rel="preload" href="./_app/immutable/chunks/late.js" as="script">
		<script>import("./_app/immutable/nodes/9.lazy.js")</script>`;
	expect(firstLoad(html)).toEqual([
		'_app/immutable/entry/start.a.js',
		'_app/immutable/nodes/2.b.js'
	]);
	expect(firstLoad('<p>no scripts</p>')).toEqual([]);
});
