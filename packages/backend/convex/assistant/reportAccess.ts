import type { Doc } from "../_generated/dataModel";

type ToolReaders = "internals" | "board";

export const TOOL_READERS: ReadonlyMap<string, ToolReaders> = new Map([
	["find_actions", "internals"],
	["get_board_meetings", "board"],
	["get_companies", "internals"],
	["get_emails", "internals"],
	["get_event_details", "internals"],
	["get_event_feedback", "internals"],
	["get_event_figures", "internals"],
	["get_event_tasks", "internals"],
	["get_event_traffic", "internals"],
	["get_events", "internals"],
	["get_invoices", "board"],
	["get_job_listings", "internals"],
	["get_members", "internals"],
	["get_organization", "internals"],
	["get_pages", "internals"],
	["get_products", "internals"],
	["get_reminders", "internals"],
	["get_semester_plan", "internals"],
	["get_statistics", "internals"],
	["get_forecast", "internals"],
	["get_study_programs", "internals"],
	["get_web_traffic", "internals"],
	["list_documents", "internals"],
	["propose_action", "board"],
	["read_code", "internals"],
	["read_document", "internals"],
	["search_code", "internals"],
	["search_documents", "internals"],
	["search_web", "internals"],
	["show_chart", "internals"],
]);

function hasRestrictedContent({ answer, hasThread, fileIds }: Doc<"assistantTurns">) {
	const { toolCalls, sources } = answer;
	if (hasThread || fileIds) return true;
	if (!toolCalls) return sources.length > 0;
	return toolCalls.some(
		({ name, isRestricted }) => isRestricted || TOOL_READERS.get(name) !== "internals",
	);
}

export function listReportableTurns(turns: readonly Doc<"assistantTurns">[]) {
	const restrictedIndex = turns.findIndex(hasRestrictedContent);
	return restrictedIndex < 0 ? turns : turns.slice(0, restrictedIndex);
}
