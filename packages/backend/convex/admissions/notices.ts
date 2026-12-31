import { isOfferUnanswered } from "@workspace/shared/admissions";
import { ADMISSIONS_PATH } from "@workspace/shared/constants/urls";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { pluralize } from "@workspace/shared/utils";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../functions";
import { enqueueSystemMessage } from "../iam/notifications";
import { getBifrostOrigin } from "../lib/origins";
import { findDueBoardReminder } from "./rules";

type Period = Doc<"admissionPeriods">;
type Summary = NonNullable<Period["closeSummary"]>;

function buildReviewLink() {
	return `<${getBifrostOrigin()}/organization#interne|Sjekk de nye medlemmene i Bifrost>`;
}

function notifyBoard(ctx: MutationCtx, periodId: Period["_id"], event: string, text: string) {
	return enqueueSystemMessage(ctx, {
		channel: SYSTEM_ALERTS_CHANNEL,
		clientMsgId: `admissions:${event}:${periodId}`,
		text,
	});
}
export async function notifyApplicationDeadline(ctx: MutationCtx, period: Period) {
	const reminderKind = findDueBoardReminder(period, Date.now());
	if (!reminderKind) return;
	if (reminderKind === "retention") {
		await notifyBoard(
			ctx,
			period._id,
			"retention",
			`Søknader og notater slettes automatisk innen ett døgn. <${getBifrostOrigin()}${ADMISSIONS_PATH}|Sjekk ubesvarte tilbud i Bifrost> før navnene forsvinner.`,
		);
		return;
	}

	await notifyBoard(
		ctx,
		period._id,
		"deadline",
		`Søknadsfristen er ute for ${period.title}. <${getBifrostOrigin()}${ADMISSIONS_PATH}|Planlegg intervjuer i Bifrost>.`,
	);
}

export async function summarizeOffers(
	ctx: MutationCtx,
	periodId: Period["_id"],
	applications: Doc<"admissionApplications">[],
): Promise<Summary> {
	const accepted = applications.filter((application) => application.offerStatus === "accepted");
	const unansweredCount = applications.filter(isOfferUnanswered).length;
	const readyFlags = await Promise.all(
		accepted.map(async (application) => {
			const account = await ctx.db
				.query("memberAccounts")
				.withIndex("by_userId", (q) => q.eq("userId", application.userId))
				.first();
			if (!account || !application.onboardingStartedAt || account.stage !== "active") return false;
			if (isProvisioned(account)) return true;
			await ctx.db.patch(account._id, { pendingAdmissionNotice: periodId });
			return false;
		}),
	);
	return {
		accepted: accepted.length,
		ready: readyFlags.filter(Boolean).length,
		unanswered: unansweredCount,
	};
}

function isProvisioned(account: Doc<"memberAccounts">) {
	return (
		account.stage === "active" &&
		account.welcomeSentAt !== undefined &&
		(account.google === "created" || account.google === "existing")
	);
}
function notifyProvisioned(ctx: MutationCtx, id: Period["_id"], total: number) {
	return notifyBoard(
		ctx,
		id,
		"ready",
		`${pluralize(total, "konto", "kontoer")} ble satt opp. ${buildReviewLink()}.`,
	);
}
export async function notifyClosed(ctx: MutationCtx, period: Period) {
	const { accepted, ready, unanswered } = period.closeSummary ?? {
		accepted: 0,
		ready: 0,
		unanswered: 0,
	};
	const unansweredNote = unanswered
		? ` ${unanswered} tilbud uten svar. Bekreft at søkerne ønsker plass før dere eventuelt <${getBifrostOrigin()}/organization#interne|oppretter konto manuelt i Bifrost>.`
		: "";
	await notifyBoard(
		ctx,
		period._id,
		"closed",
		`Opptaket er avsluttet. Søknader og notater er slettet.${unansweredNote}`,
	);
	if (!accepted) return;
	if (accepted === ready) await notifyProvisioned(ctx, period._id, accepted);
	else {
		const status =
			accepted === 1
				? "Én konto må følges opp i Bifrost."
				: `Minst én av ${accepted} kontoer må følges opp i Bifrost.`;
		await notifyBoard(ctx, period._id, "incomplete", `${status} ${buildReviewLink()}.`);
	}
}

export async function finishAccountNotice(ctx: MutationCtx, accountId: Id<"memberAccounts">) {
	const account = await ctx.db.get(accountId);
	if (!account?.pendingAdmissionNotice || !isProvisioned(account)) return;
	const period = await ctx.db.get(account.pendingAdmissionNotice);
	await ctx.db.patch(accountId, { pendingAdmissionNotice: undefined });
	if (!period?.closeSummary) return;
	const summary = { ...period.closeSummary, ready: period.closeSummary.ready + 1 };
	await ctx.db.patch(period._id, { closeSummary: summary });
	if (period.deletedAt !== undefined && summary.ready === summary.accepted)
		await notifyProvisioned(ctx, period._id, summary.accepted);
}
