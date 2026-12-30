import { BIFROST_LOCAL_URL, BIFROST_URL } from "@workspace/shared/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApplicationFixture } from "../../../test/admissions-fixtures";
import { notifyApplicationDeadline, notifyClosed } from "../notices";
import { findDueBoardReminder } from "../rules";

vi.mock("../rules", async (original) => ({
	...(await original<typeof import("../rules")>()),
	findDueBoardReminder: vi.fn(),
}));

afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

const summary = { accepted: 2, ready: 1, unanswered: 1 };

describe.each([
	{ where: "local", appEnv: "local", origin: BIFROST_LOCAL_URL, other: BIFROST_URL },
	{ where: "local Clerk", appEnv: undefined, origin: BIFROST_LOCAL_URL, other: BIFROST_URL },
	{ where: "hosted", origin: BIFROST_URL, other: BIFROST_LOCAL_URL },
])("admission notices on a $where backend", ({ where, appEnv, origin, other }) => {
	it.each([
		{ notice: "deadline", reminder: "deadline" as const, path: "/organization?tab=admissions" },
		{ notice: "retention", reminder: "retention" as const, path: "/organization?tab=admissions" },
		{ notice: "incomplete accounts", closeSummary: summary, path: "/organization#interne" },
		{
			notice: "ready accounts",
			closeSummary: { ...summary, ready: 2 },
			path: "/organization#interne",
		},
	])("links the $notice notice to that Bifrost", async ({ reminder, closeSummary, path }) => {
		vi.useFakeTimers();
		if (where !== "hosted") {
			vi.stubEnv("APP_ENV", appEnv);
			vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
		}
		const { t, periodId } = await createApplicationFixture();

		const texts = await t.run(async (ctx) => {
			const period = await ctx.db.get(periodId);
			if (!period) throw new Error("Missing period");
			if (reminder) {
				vi.mocked(findDueBoardReminder).mockReturnValue(reminder);
				await notifyApplicationDeadline(ctx, period);
			} else await notifyClosed(ctx, { ...period, closeSummary });
			const messages = await ctx.db.query("slackSystemDeliveries").collect();
			return messages.map((message) => message.text);
		});

		expect(texts.join("\n")).toContain(`<${origin}${path}|`);
		expect(texts.join("\n")).not.toContain(other);
	});
});
