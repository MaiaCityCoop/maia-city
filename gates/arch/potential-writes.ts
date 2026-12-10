// I-368: potential throughput only goes up. Prints the pipeline's potential GitHub writes an hour
// (api/capacity.ts: the binding minimum of the limits that bound it); its gate is a ratchet (>=),
// so a change that lowers it fails, and lowering the gate is a person's decision at signing.
import { potential } from '../../api/capacity';

const p = potential().github_writes_per_hour;
console.error(`github_writes_per_hour = ${p.value}, bound by ${p.bound}`);
console.log(p.value);
