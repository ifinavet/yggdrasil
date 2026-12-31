import { formatMeetingLines } from "@workspace/shared/board-meetings";
import { buildDocUrl } from "@workspace/shared/constants";
import { escapeSlack } from "@workspace/shared/slack/alerts";
import { formatDay } from "@workspace/shared/time";
import type { NoticeKind, Plan } from "./rules";

function formatHeading(kind: NoticeKind, plan: Plan, announcedPlan: Plan | undefined) {
	if (kind === "invitation" || !announcedPlan) return "*Neste styremøte*";
	const day = formatDay(announcedPlan.date, "longNoYear");
	if (kind === "cancellation") return `*Styremøtet ${day} er avlyst*`;
	if (announcedPlan.date !== plan.date) return `*Styremøtet ${day} er flyttet*`;
	return announcedPlan.time === plan.time && announcedPlan.room === plan.room
		? `*Styremøtet ${day} har fått ny referent*`
		: `*Styremøtet ${day} har fått nytt tidspunkt eller rom*`;
}

export function formatNoticeText(
	kind: NoticeKind,
	plan: Plan,
	announcedPlan: Plan | undefined,
	docId: string,
	secretary: string | undefined,
) {
	const title = formatHeading(kind, plan, announcedPlan);
	if (kind === "cancellation") return title;
	return [
		title,
		...formatMeetingLines({
			...plan,
			room: escapeSlack(plan.room),
			secretary: secretary && escapeSlack(secretary),
		}),
		`<${buildDocUrl(docId)}|Åpne saksliste>`,
	].join("\n");
}
