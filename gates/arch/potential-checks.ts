// I-368: potential throughput only goes up. Prints how many PR checks may run or wait for a runner
// before intent starts hold (api/capacity.ts: the binding minimum of the limits that bound it). Its
// gate is a ratchet (>=), so a change that lowers it fails; lowering the gate is a person's call.
import { potential } from '../../api/capacity';

const p = potential().checks_at_once;
console.error(`checks_at_once = ${p.value}, bound by ${p.bound}`);
console.log(p.value);
