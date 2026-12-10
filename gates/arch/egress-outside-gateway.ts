// I-191: one way out to a third party. Counts, in api, every network call made around the transport
// in api/services/transport.ts: the global fetch (fetch(...) or globalThis.fetch(...)), node's http
// or https request, and new WebSocket. Call egress(service, url, init) instead, and declare the
// service's hosts, timeout and retries in api/services/registry.ts. A client's own method named
// fetch (RedPill's attested connection, aci.fetch) is its transport and is not counted. Must be 0.
// The rule is a row of OUTSIDE in gates/arch/lib.ts (I-331).
import { outside } from './lib';

outside('egress-outside-gateway');
