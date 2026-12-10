// The shared brain's public face for the rest of api/ (I-183): what a session is briefed with.
export {
	DEFAULT_PROJECT,
	cueText,
	projectOf,
	renderWake,
	type CueItem,
	type Wake
} from './briefing';

// I-374: what the ops and scripts use of the brain's laws, ranking, passages, embedder and fence.
export {
	distinctive,
	due,
	linkable,
	linkStrength,
	sameLesson,
	UPKEEP,
	writtenLesson,
	type Depth
} from './consolidate';
export {
	classify,
	decayStep,
	importance,
	initialDynamics,
	livedHours,
	reconsolidate,
	searchWords
} from './laws';
export type { Memory } from './types';
export { configureEmbedder, embedAll, getEmbedder, hosted, sized } from './embed';
export { passages, PASSAGE, SOURCE_HASH_SQL, textHash } from './passages';
export { FUSION, fuse, MEANING, meaningOrder, order, spread, type Link, type Node } from './rank';
export { holdsSecret } from './secrets';
export { WORDING } from './wording';
export { fencedForAgents, fencedOutside } from './fence';
