import { formatMeetingLines } from "@workspace/shared/board-meetings";
import { buildDocUrl } from "@workspace/shared/constants";
import { escapeSlack } from "@workspace/shared/slack/alerts";
import { formatDay } from "@workspace/shared/time";
import type { NoticeKind, Plan } from "./rules";

function formatHeading(kind: NoticeKind, plan: Plan, announced: Plan | undefined) {
	if (kind === "invitation" || !announced) return "*Neste styremøte*";
	const day = formatDay(announced.date, "longNoYear");
	if (kind === "cancellation") return `*Styremøtet ${day} er avlyst*`;
	if (announced.date !== plan.date) return `*Styremøtet ${day} er flyttet*`;
	return announced.time === plan.time && announced.room === plan.room
		? `*Styremøtet ${day} har fått ny referent*`
		: `*Styremøtet ${day} har fått nytt tidspunkt eller rom*`;
}

export function formatNoticeText(
	kind: NoticeKind,
	plan: Plan,
	announced: Plan | undefined,
	docId: string,
	secretary: string | undefined,
) {
	const title = formatHeading(kind, plan, announced);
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
