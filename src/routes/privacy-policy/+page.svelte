<script lang="ts">
	import Legal from '#lib/Legal.svelte';
	// I-113: the policy's words are a file fetched with the page, not part of the app's JavaScript
	// (G-129). Our own static text, drawn as written.
	import policyUrl from '#lib/assets/privacy-policy.html?url';

	let policy = $state('');
	fetch(policyUrl)
		.then((r) => (r.ok ? r.text() : ''))
		.then(
			(t) => (policy = t),
			() => {}
		);
</script>

<Legal title="Privacy Policy">
	{@html policy}
</Legal>
