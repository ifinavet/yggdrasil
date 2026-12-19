import { describe, expect, it } from "vitest";
import { insertEvent, insertRegistration, insertUser, setup } from "../../test/fixtures";
import { markAttendance } from "./attendance";

describe("markAttendance", () => {
	it("logs a system mark without a marker and sets the mark time", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const user = await insertUser(t, "bruker@example.com");
		const registrationId = await insertRegistration(t, eventId, user._id, "registered");

		await t.run(async (ctx) => {
			const registration = await ctx.db.get(registrationId);
			if (!registration) throw new Error("registration missing");
			await markAttendance(ctx, registration, "late", undefined, 1234);
		});

		const { entries, registration } = await t.run(async (ctx) => ({
			entries: await ctx.db.query("attendanceLog").collect(),
			registration: await ctx.db.get(registrationId),
		}));
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({ toStatus: "late", at: 1234 });
		expect(entries[0]).not.toHaveProperty("markedBy");
		expect(registration).toMatchObject({ attendanceStatus: "late", attendanceTime: 1234 });
	});
});
