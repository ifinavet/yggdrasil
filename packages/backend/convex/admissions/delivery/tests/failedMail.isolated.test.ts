import { HOUR_MS } from "@workspace/shared/time";
import { afterEach, expect, it, vi } from "vitest";
import { createApplicationFixture, insertInterview } from "../../../../test/admissions-fixtures";
import { loadOperations } from "../../../../test/admissions-workflow";
import { api, internal } from "../../../_generated/api";
import { trackedEmail } from "../../../lib/trackedEmail";

const notice = vi.hoisted(() => vi.fn());
vi.mock("../slack", () => ({
	createAdmissionsSlack: () => ({ hasMessage: async () => false, postMessage: notice }),
	ensureAdmissionsChannel: async () => "admissions",
}));

afterEach(() => {
	notice.mockReset();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("remind: invalid recipient", async () => {
	const { t, applicationId, periodId, now } = await createApplicationFixture();
	const interviewId = await insertInterview(t, periodId, applicationId, { publishedAt: now });
	vi.spyOn(trackedEmail, "sendEmail").mockRejectedValue(new Error("Invalid address"));
	await expect(
		t.action(internal.admissions.delivery.actions.execute, {
			operation: {
				kind: "remind_1d",
				periodId,
				applicationId,
				interviewId,
				revision: 1,
				dueAt: now,
				idempotencyKey: "reminder",
			},
		}),
	).rejects.toThrow("Invalid address");
	expect(notice).toHaveBeenCalledWith(
		"admissions",
		expect.stringContaining("Påminnelse"),
		`reminder-1d:${interviewId}:1`,
		true,
	);
});

it.each(["bounced", "failed", "complained", "delivery_delayed"])(
	"deliveryFailure: %s",
	async (status) => {
		vi.useFakeTimers();
		const { t, applicationId, periodId } = await createApplicationFixture();
		await t.mutation(internal.admissions.delivery.tracking.recordQueued, {
			periodId,
			applicationId,
			kind: "rejection",
			emailId: "rejection",
			idempotencyKey: "decision",
		});
		await t.mutation(internal.admissions.delivery.tracking.recordProviderEvent, {
			emailId: "rejection",
			type: `email.${status}`,
		});
		const [job] = await t.run((ctx) => loadOperations(ctx));
		if (!job?.deliveryId) throw new Error("Missing notice");
		const send = vi.spyOn(trackedEmail, "sendEmail");
		await t.action(internal.admissions.delivery.actions.execute, {
			operation: {
				periodId,
				applicationId,
				deliveryId: job.deliveryId,
				kind: "delivery_failure",
				idempotencyKey: job.idempotencyKey,
				dueAt: job.dueAt,
				revision: 1,
			},
		});
		expect(notice).toHaveBeenCalledTimes(1);
		const message = notice.mock.calls[0]?.[1];
		expect(message).toContain("bifrost.ifinavet.no/organization?tab=admissions");
		expect(message).not.toContain("@");
		expect(message).not.toContain("rejection");
		expect(send).not.toHaveBeenCalled();
	},
);

it.each([
	["failed", "failed", 1],
	["bounced", "bounced", 1],
	["delivered", "delivered", 0],
	["delivery_delayed", "delayed", 1],
	["queued", "queued", 0],
] as const)("recover: %s without webhook", async (status, expected, alerts) => {
	vi.useFakeTimers();
	const { t, periodId, applicationId, adminClient, applicantClient } =
		await createApplicationFixture();
	const tracking = internal.admissions.delivery.tracking;
	const id = await t.mutation(tracking.recordQueued, {
		applicationId,
		periodId,
		kind: "offer",
		idempotencyKey: "offer",
		emailId: "batch",
	});
	const check = vi.spyOn(trackedEmail, "status").mockResolvedValue({
		status,
		errorMessage: "private provider response",
		bounced: status === "bounced",
		failed: status === "failed",
		deliveryDelayed: status === "delivery_delayed",
		complained: false,
		opened: false,
		clicked: false,
	});
	await t.mutation(tracking.recover, {});
	await t.mutation(tracking.recover, {});
	expect(check).toHaveBeenCalledTimes(1);
	const delivery = await t.run((ctx) => ctx.db.get(id));
	expect(delivery?.status).toBe(expected);
	expect(delivery?.error).not.toBe("private provider response");
	const overview = await adminClient.query(api.admissions.queries.adminOverview, { periodId });
	expect(overview?.deliveryIssues).toHaveLength(alerts);
	await expect(
		applicantClient.query(api.admissions.queries.adminOverview, { periodId }),
	).rejects.toThrow();
	if (alerts)
		await t.mutation(tracking.recordProviderEvent, { emailId: "batch", type: `email.${status}` });
	expect(await t.run((ctx) => loadOperations(ctx))).toHaveLength(alerts);
});

it("recover: unconfirmed delivery and late bounce", async () => {
	vi.useFakeTimers();
	const { t, periodId, applicationId } = await createApplicationFixture();
	const tracking = internal.admissions.delivery.tracking;
	const id = await t.mutation(tracking.recordQueued, {
		periodId,
		applicationId,
		kind: "rejection",
		emailId: "missing",
		idempotencyKey: "unknown",
	});
	vi.spyOn(trackedEmail, "status").mockResolvedValue(null);
	const original = await t.run((ctx) => ctx.db.get(id));
	if (!original) throw new Error("Missing delivery");
	vi.setSystemTime(Math.ceil(original._creationTime) + HOUR_MS);
	await t.mutation(tracking.recover, {});
	expect((await t.run((ctx) => ctx.db.get(id)))?.status).toBe("delayed");
	const [job] = await t.run((ctx) => loadOperations(ctx));
	if (!job) throw new Error("Missing delayed notice");
	await t.mutation(tracking.recordProviderEvent, { emailId: "missing", type: "email.bounced" });
	expect(
		await t.query(internal.admissions.internal.isOperationCurrent, {
			operation: {
				kind: "delivery_failure",
				periodId,
				applicationId,
				deliveryId: id,
				idempotencyKey: job.idempotencyKey,
				dueAt: job.dueAt,
				revision: 1,
			},
		}),
	).toBe(false);
});
