// The outbox's brain adapter (I-267): one cycle of the brain's upkeep (it runs only what is due),
// under its own budget.
import { upkeep } from '../ops/brain-upkeep';
import { adapter } from './adapter';

export const brain = adapter<{ kind: 'upkeep' }>({
	budget: { perMinute: 2, perHour: 12 },
	kinds: {
		upkeep: {
			key: () => 'upkeep:brain',
			deliver: (ctx) => upkeep(ctx)
		}
	}
});
