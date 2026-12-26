import { render } from "@react-email/render";
import AvailableSeatEmail from "@workspace/emails/available-seat-email";
import { NAVET_LOGO_URL } from "@workspace/emails/constants";
import EventReminderEmail from "@workspace/emails/event-reminder-email";
import FeedbackEmail from "@workspace/emails/feedback-email";
import FreeForAllEmail from "@workspace/emails/free-for-all-email";
import LockedOutEmail from "@workspace/emails/locked-out-email";
import PointsEmail from "@workspace/emails/point-email";
import WorkspaceWelcomeEmail from "@workspace/emails/workspace-welcome-email";
import { MIDGARD_URL } from "@workspace/shared/constants";
import { EVENT_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { expect, it } from "vitest";

const url = "https://ifinavet.example.test/events/1";
const signature = { name: "Kari Nordmann", email: "kari@example.test" };
const contactLink = `mailto:${EVENT_CONTACT_EMAIL}`;
const profileLink = `${MIDGARD_URL}/profile`;

it.each([
	{
		name: "available seat",
		email: AvailableSeatEmail({ event: "Bedpres", url }),
		preview: "Det er blitt en ledig plass på Bedpres",
		links: [url, contactLink],
	},
	{
		name: "free for all",
		email: FreeForAllEmail({ event: "Bedpres", url, availableSeats: 3 }),
		preview: "3 ledige plasser!",
		links: [url, contactLink],
	},
	{
		name: "locked out",
		email: LockedOutEmail(),
		preview: "Du har fått for mange prikker.",
		links: [profileLink, contactLink],
	},
	{
		name: "points",
		email: PointsEmail({ severity: 2, reason: "Møtte ikke opp" }),
		preview: "Du har fått 2 prikker.",
		links: [profileLink, contactLink],
	},
	{
		name: "event reminder",
		email: EventReminderEmail({
			company: "Fjordkode",
			time: "mandag kl. 16:15",
			location: "på Escape",
			eventUrl: url,
			signature,
		}),
		preview: "bedriftspresentasjon med Fjordkode mandag kl. 16:15",
		links: [url, `mailto:${signature.email}`],
	},
	{
		name: "workspace welcome",
		email: WorkspaceWelcomeEmail({
			firstName: "Ola",
			workspaceEmail: "ola@example.test",
			slackInviteLink: url,
		}),
		preview: "Velkommen til Navet, her er kontoen din.",
		links: [url],
	},
])(
	"gives the $name email the logo, its preview text and its links",
	async ({ email, preview, links }) => {
		const html = await render(email);

		expect(html).toContain('lang="no"');
		expect(html).toContain(`src="${NAVET_LOGO_URL}"`);
		expect(html).toContain(preview);
		for (const link of links) expect(html).toContain(`href="${link}"`);
	},
);

it("signs the feedback email once, with the given signature", async () => {
	const html = await render(
		FeedbackEmail({ firstName: "Ola", companyName: "Fjordkode", signature, url, reminder: false }),
	);

	expect(html.split("Med vennlig hilsen,")).toHaveLength(2);
	expect(html).toContain(`href="mailto:${signature.email}"`);
});
