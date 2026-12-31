import { JOB_LISTING_ORDER_DEFAULTS } from "@workspace/shared/job-listing-orders";
import { describe, expect, it } from "vitest";
import { asUser, insertMember, setup } from "../../test/fixtures";
import { api } from "../_generated/api";

async function createRoleClient(role: "admin" | "editor") {
	const { t } = await setup();
	const user = await insertMember(t, role, `${role}@example.test`);
	return asUser(t, user);
}

describe("job listing order settings", () => {
	it("lets an admin save the settings", async () => {
		const admin = await createRoleClient("admin");
		const settings = { ...JOB_LISTING_ORDER_DEFAULTS, open: !JOB_LISTING_ORDER_DEFAULTS.open };

		await admin.mutation(api.jobListingOrders.settings.save, { settings });

		expect(await admin.query(api.jobListingOrders.settings.current, {})).toEqual(settings);
	});

	it("refuses callers below admin", async () => {
		const editor = await createRoleClient("editor");

		await expect(
			editor.mutation(api.jobListingOrders.settings.save, {
				settings: JOB_LISTING_ORDER_DEFAULTS,
			}),
		).rejects.toThrow("Unauthorized");
	});
});
