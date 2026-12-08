// I-146: the account system's side of onboarding (live, api/auth.ts). A passkey account starts
// with a placeholder address (<id>@passkey.invalid); Better Auth's emailOTP change-email flow puts
// a verified email on the same user. The token then carries it, so every environment (next) knows
// the person is at level 2 without accounts of its own.
import { sendMail } from '../mail';

const PLACEHOLDER = /@passkey\.invalid$/;

/** The claims a verified, real email adds to live's JWT; nothing otherwise. */
export function emailClaims(user: { email?: string | null; emailVerified?: boolean | null }) {
	if (!user.emailVerified || !user.email || PLACEHOLDER.test(user.email)) return {};
	return { email: user.email, email_verified: true as const };
}

/** emailOTP's sender: the code goes out by the mail module. */
export async function sendCode(data: { email: string; otp: string; type: string }) {
	await sendMail(data.email, 'email-code', { otp: data.otp });
}

/** After the code round trip: level 2, and its (mock) budget mail. */
export async function sendLevelTwo(user: { email: string; name: string }) {
	if (PLACEHOLDER.test(user.email)) return;
	await sendMail(user.email, 'level-2', { name: user.name });
}
