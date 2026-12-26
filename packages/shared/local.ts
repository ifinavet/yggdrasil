export function isLocalConvexUrl(url: string | undefined): boolean {
	return /^http:\/\/(127\.0\.0\.1|localhost):321[02468]$/.test(url ?? "");
}

export const localUser = {
	id: "local-developer",
	firstName: "Local",
	lastName: "Developer",
	fullName: "Local Developer",
	username: "local-developer",
	imageUrl: "",
	emailAddresses: [{ emailAddress: "developer@example.test" }],
	primaryEmailAddress: { emailAddress: "developer@example.test" },
};

export type LocalUser = typeof localUser;

export const localIdentity = {
	subject: localUser.id,
	givenName: localUser.firstName,
	familyName: localUser.lastName,
	email: localUser.primaryEmailAddress.emailAddress,
	profileUrl: localUser.imageUrl,
};
