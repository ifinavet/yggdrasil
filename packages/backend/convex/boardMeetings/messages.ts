import { meetingLines } from "@workspace/shared/board-meetings";
import { docUrl } from "@workspace/shared/constants";
import { formatSemesterDay } from "@workspace/shared/time";
import { escapeSlack } from "../events/slack/messages";
import type { NoticeKind, Plan } from "./rules";

const longDay = (date: string) => formatSemesterDay(date, "longNoYear");

function heading(kind: NoticeKind, plan: Plan, announced: Plan | undefined) {
	if (kind === "invitation" || !announced) return "*Neste styremøte*";
	const day = longDay(announced.date);
	if (kind === "cancellation") return `*Styremøtet ${day} er avlyst*`;
	return announced.date === plan.date
		? `*Styremøtet ${day} har fått nytt tidspunkt eller rom*`
		: `*Styremøtet ${day} er flyttet*`;
}

export function noticeText(
	kind: NoticeKind,
	plan: Plan,
	announced: Plan | undefined,
	docId: string,
) {
	const title = heading(kind, plan, announced);
	if (kind === "cancellation") return title;
	return [
		title,
		...meetingLines({ ...plan, room: escapeSlack(plan.room) }),
		`<${docUrl(docId)}|Åpne saksliste>`,
	].join("\n");
}
