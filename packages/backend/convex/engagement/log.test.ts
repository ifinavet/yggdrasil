import { describe, expect, it } from "vitest";
import { insertEvent, insertUser, listRegistrationLog, setup } from "../../test/fixtures";
import { logRegistrationChange } from "./log";

describe("logRegistrationChange", () => {
	it("records the given change with the registration's current status as fromStatus", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const user = await insertUser(t, "bruker@example.com");
		const futureTime = Date.now() + 60_000;

		await t.run((ctx) =>
			logRegistrationChange(
				ctx,
				{ eventId, userId: user._id, status: "registered" },
				"unregistered",
				futureTime,
			),
		);

		const logs = await listRegistrationLog(t, eventId);
		expect(logs).toHaveLength(1);
		expect(logs[0]).toMatchObject({
			eventId,
			userId: user._id,
			change: "unregistered",
			fromStatus: "registered",
			at: futureTime,
		});
	});

	it("defaults fromStatus to undefined and at to now when not given", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const user = await insertUser(t, "bruker2@example.com");
		const startedAt = Date.now();

		await t.run((ctx) => logRegistrationChange(ctx, { eventId, userId: user._id }, "registered"));

		const [entry] = await listRegistrationLog(t, eventId);
		expect(entry?.fromStatus).toBeUndefined();
		expect(entry?.at).toBeGreaterThanOrEqual(startedAt);
		expect(entry?.change).toBe("registered");
	});
});
