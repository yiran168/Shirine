import { getPermissionText } from "../i18n/permission";
import { nextAccessStep } from "./cover-visibility";

export type PostEncryptionData = {
	encrypted?: boolean;
	password?: string | number;
	requiresPassword?: boolean;
	permissionType?: string;
};

/**
 * Resolves whether a post is encrypted / password protected.
 * Returns true if the post is marked as encrypted, requires a password,
 * has a password permission type, or has a password string configured.
 * Never throws on valid encrypted post objects even if password is omitted
 * by the public API for security.
 */
export function isEncryptedPost(data?: PostEncryptionData | null): boolean {
	if (!data) return false;
	const hasPassword =
		data.password !== undefined && String(data.password).trim().length > 0;
	return Boolean(
		data.encrypted ||
		data.requiresPassword ||
		data.permissionType === "password" ||
		hasPassword
	);
}

/** Keep a hidden excerpt private while describing the next step accurately.
 * The generic password notice remains available in all site languages. */
export function privatePostSummary(
	data: PostEncryptionData & {
		isUnlocked?: boolean;
		isAuthenticated?: boolean;
		lockReason?: string;
		requiredPoints?: number;
	},
	lang: string,
	passwordNotice: string,
): string {
	const t = getPermissionText(lang);
	if (data.isUnlocked && !data.lockReason) return t.unlocked;
	switch (nextAccessStep(data)) {
		case "login_required": return t.signInPost;
		case "points_required": return t.pointsRequired.replace("{points}", String(data.requiredPoints ?? 0));
		default: return passwordNotice;
	}
}
