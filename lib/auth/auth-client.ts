import { adminClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
	plugins: [adminClient()],
});

export function getAuthErrorMessage(
	error: { message?: string; code?: string } | null | undefined,
	fallback: string,
): string {
	if (!error) return fallback;
	if (error.code === "INVALID_ORIGIN") {
		return "Invalid request origin. Please verify your origin or server configuration.";
	}
	return error.message || fallback;
}
