import type { Doc } from "@workspace/backend/convex/dataModel";

export function formatClosedRegistrationLabel(
	event: Pick<Doc<"events">, "published" | "externalEvent">,
	ownStatus: Doc<"registrations">["status"] | undefined,
	hasStarted: boolean,
): string | null {
	if (!ownStatus && !event.published) return "Arrangementet er ikke publisert";
	if (!ownStatus && event.externalEvent) return "Påmeldingen skjer utenfor Navet";
	if (hasStarted && ownStatus !== "registered") return "Påmeldingen er stengt";
	return null;
}
