import { expect, it, vi } from "vitest";
import {
	admissionApplicationFixture,
	insertInternalGroup,
	insertInterview,
} from "../../../../test/admissions-fixtures";
import { api } from "../../../_generated/api";
import { trackedEmail } from "../../../lib/trackedEmail";

const preview = api.admissions.delivery.actions.preview;

it("renders a personal offer and a masked welcome message without sending or granting access", async () => {
	const offerDeadline = Date.UTC(2028, 1, 1, 15, 15);
	const { t, adminClient, applicantClient, applicationId } = await admissionApplicationFixture(
		{},
		{
			decision: "accepted",
			reviewedWorkspaceEmail: "member@ifinavet.no",
			offerDeadline,
		},
	);
	const reviewedGroupId = await insertInternalGroup(t, "Web");
	await t.run((ctx) => ctx.db.patch(applicationId, { reviewedGroupId }));
	const args = { applicationId, expectedRevision: 1, kind: "decision" as const };
	await expect(applicantClient.action(preview, args)).rejects.toThrow();
	await expect(t.action(preview, args)).rejects.toThrow();
	await expect(adminClient.action(preview, { ...args, expectedRevision: 2 })).rejects.toThrow(
		"endret",
	);
	const mail = await adminClient.action(preview, args);
	expect(mail.recipient).toBe("applicant@uio.no");
	expect(mail.html).toContain("Web");
	expect(mail.html).toContain("Gratulerer");
	expect(mail.html).toContain("🎉");
	expect(mail.html).toContain("💙");
	expect(mail.html).toContain("16:15");
	expect(mail.subject).toContain("Tilbud");
	const welcome = await adminClient.action(preview, { ...args, kind: "welcome" });
	expect(welcome.html).toContain("member@ifinavet.no");
	expect(welcome.html).toContain("Skjult passord");
	expect(welcome.html).toContain("interne plattform");
	expect(welcome.html).toContain(">bifrost.ifinavet.no</a>");
	expect(await t.run((ctx) => ctx.db.query("memberAccounts").collect())).toEqual([]);
	expect(await t.run((ctx) => ctx.db.query("admissionDeliveries").collect())).toEqual([]);
});

it("renders invitations, room changes, moves, reminders and cancellations from the schedule", async () => {
	const { t, adminClient, periodId, applicationId } = await admissionApplicationFixture();
	await insertInterview(t, periodId, applicationId, {
		startAt: Date.UTC(2027, 0, 10, 9, 30),
		endAt: Date.UTC(2027, 0, 10, 9, 55),
	});
	for (const [kind, title] of [
		["invite", "Intervju for"],
		["room", "Nytt intervjurom"],
		["move", "Ny intervjutid"],
		["reminder", "Påminnelse"],
		["cancel", "avlyst"],
	] as const) {
		const mail = await adminClient.action(preview, {
			applicationId,
			expectedRevision: 1,
			kind,
			...(kind === "room" && { room: "Ada" }),
		});
		expect(mail.subject).toContain(title);
		expect(mail.html).toContain(kind === "room" ? "Ada" : "Beta");
		if (kind !== "cancel") {
			expect(mail.html).toContain("Legg til i Google Kalender");
			expect(mail.html).toContain("%2Fadmissions");
			expect(mail.html).toContain("20270110T093000Z%2F20270110T095500Z");
			if (kind === "invite") expect(mail.html).toContain("Intervjutiden er bekreftet");
			expect(mail.html).toContain("Gaustadalléen 23B, Oslo");
			expect(mail.html).toContain(
				"https://www.google.com/maps/search/?api=1&amp;query=Gaustadall%C3%A9en%2023B%2C%20Oslo",
			);
		}
	}
});

it("sends test rejections only to the authenticated admin", async () => {
	const { adminClient, applicantClient, applicationId } = await admissionApplicationFixture(
		{},
		{ decision: "rejected" },
	);
	const send = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("mock" as never);
	try {
		const args = { applicationId, expectedRevision: 1, kind: "decision" as const, test: true };
		await expect(applicantClient.action(preview, args)).rejects.toThrow();
		await expect(
			adminClient.action(preview, { ...args, ...{ to: "attacker@example.test" } }),
		).rejects.toThrow();
		const mail = await adminClient.action(preview, args);
		expect(send).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({
				to: "admin@example.test",
				subject: `[TEST] ${mail.subject}`,
				html: mail.html,
			}),
		);
	} finally {
		send.mockRestore();
	}
});

it.each([undefined, "https://example.test/slack"])(
	"explains required Slack setup before Bifrost with invite %s",
	async (slackInviteLink) => {
		const { render } = await import("@react-email/render");
		const { default: Welcome } = await import("@workspace/emails/workspace-welcome-email");
		const html = await render(
			Welcome({ firstName: "Ina", workspaceEmail: "ina@ifinavet.no", slackInviteLink }),
		);
		expect(html).toContain("2. Bli med i Slack (obligatorisk)");
		expect(html.indexOf("2. Bli med i Slack")).toBeLessThan(html.indexOf("3. Logg inn i Bifrost"));
		expect(html).toContain(slackInviteLink ?? "Svar på denne e-posten");
	},
);
