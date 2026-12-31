export const ACCESS_RIGHTS = ["super-admin", "admin", "editor", "internal"] as const;
export type AccessRight = (typeof ACCESS_RIGHTS)[number];

export const ACCESS_RIGHT_LABELS = {
	"super-admin": "superadministrator",
	admin: "administrator",
	editor: "redaktør",
	internal: "intern",
} as const satisfies Record<AccessRight, string>;
