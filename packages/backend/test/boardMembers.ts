import type { AccessRole } from "../convex/auth/accessRights";
import { asUser, insertInternal, insertMember, type TestBackend } from "./fixtures";

export async function createBoardMember(
	t: TestBackend,
	email: string,
	position: string,
	role: AccessRole,
) {
	const user = await insertMember(t, role, email);
	await insertInternal(t, user._id, position);
	return asUser(t, user);
}
