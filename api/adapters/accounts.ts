// Accounts exist only in the account system (live): there, removing someone deletes their
// account; elsewhere there is no account to delete (I-41).
import type { Accounts, Database } from './types';

export function accountsAdapter(db: Database, isAccountSystem: boolean): Accounts {
	if (!isAccountSystem) return { remove: async () => false };
	return {
		// Better Auth's session, account and passkey rows and account_role cascade with the user.
		remove: async (id) =>
			(await db.query('DELETE FROM "user" WHERE id = $1 RETURNING id', [id])).length > 0
	};
}
