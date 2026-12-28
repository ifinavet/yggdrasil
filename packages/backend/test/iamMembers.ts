import type { Id } from "../convex/_generated/dataModel";
import { insertInternalGroup } from "./admissions-fixtures";
import { grantRole, insertInternal, insertUser, type TestBackend } from "./fixtures";

export async function insertInternalMember(t: TestBackend, email: string) {
	const user = await insertUser(t, email, { firstName: "Per", lastName: "Hansen" });
	await grantRole(t, user._id, "internal");
	const groupId = await insertInternalGroup(t);
	const internalId = await insertInternal(t, user._id, "Intern", { groupId });
	return { user, internalId, groupId };
}

export function findMemberAccount(t: TestBackend, userId: Id<"users">) {
	return t.run((ctx) =>
		ctx.db
			.query("memberAccounts")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.first(),
	);
}
