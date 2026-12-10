// I-374: extraction's one door: plan a link, extract it (./ingest), and the network's error (./net).
export { ADAPTERS, extract, plan, withoutTracking, type Extracted, type Plan } from './ingest';
export { NetError, setGet, type Fetched, type Get } from './net';
