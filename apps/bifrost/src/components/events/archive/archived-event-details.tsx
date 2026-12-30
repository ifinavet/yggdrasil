import type { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { DetailRow } from "@workspace/ui/components/detail-row";
import type { FunctionReturnType } from "convex/server";
import { ArchivedDetails } from "@/components/common/archived-details";
import { formatTurnout } from "../overview/sections";

export function ArchivedEventDetails({
	event,
}: Readonly<{ event: FunctionReturnType<typeof api.events.queries.getEvent> }>) {
	return (
		<ArchivedDetails note="Svarene fra studentene ligger under Rapport." title={event.title}>
			<DetailRow
				label="Dato"
				value={formatOsloDate(event.eventStart, DATE_PATTERNS.dayMonthYear)}
			/>
			<DetailRow label="Bedrift" value={event.hostingCompanyName} />
			<DetailRow label="Sted" value={event.location} />
			<DetailRow label="Oppmøte" value={formatTurnout(event.importedTurnout ?? {})} />
		</ArchivedDetails>
	);
}
