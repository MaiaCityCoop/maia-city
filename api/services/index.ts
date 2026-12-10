// I-188: the one door to every secret. An owner (api/services/registry.ts) asks credential(name) and
// gets the value at call time, or '' where this environment has none. The value is read through
// config.readEnv, the one environment reader (G-217); nothing else in api names or reads a secret
// (G-221). Never log or return what this gives.
import { readEnv } from '../config';
import { SECRETS, type SecretName } from './registry';

export { SECRETS, type SecretName } from './registry';
/** The one way out to a third party (I-191). */
export { egress } from './transport';
/** The one address check a 'public' service dials through (I-307). */
export { isPublic, NotPublic } from './address';

/** The secret's value now, or '' when it is not set here. */
export const credential = (name: SecretName): string => readEnv(SECRETS[name].env) ?? '';

/** The secret's value; throws, naming only the variable, when it is not set. */
export function requiredCredential(name: SecretName): string {
	const value = credential(name);
	if (!value) throw new Error(`Missing required env var ${SECRETS[name].env}`);
	return value;
}
