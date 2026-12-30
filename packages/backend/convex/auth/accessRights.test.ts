import { expect, it } from "vitest";
import { asUser, grantRole, insertUser, setup } from "../../test/fixtures";
import { api } from "../_generated/api";

it.each(["super-admin", "admin", "editor", "internal", null] as const)(
	"currentRole: %s",
	async (role) => {
		const { t } = await setup();
		const user = await insertUser(t, "ada@ifinavet.no");
		if (role) await grantRole(t, user._id, role);
		expect(await asUser(t, user).query(api.auth.accessRights.currentRole, {})).toBe(role);
	},
);

it("currentRole: signed out", async () => {
	const { t } = await setup();
	expect(await t.query(api.auth.accessRights.currentRole, {})).toBeNull();
});
