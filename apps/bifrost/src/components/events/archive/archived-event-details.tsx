import type { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { DetailRow } from "@workspace/ui/components/detail-row";
import { Note } from "@workspace/ui/components/note";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import type { FunctionReturnType } from "convex/server";
import { formatTurnout } from "../overview/sections";

export function ArchivedEventDetails({
	event,
}: Readonly<{ event: FunctionReturnType<typeof api.events.queries.getEvent> }>) {
	return (
		<div className="mt-4 grid max-w-2xl gap-4">
			<Note tone="neutral">
				Hentet fra Navets arkiv. Svarene fra studentene ligger under Rapport.
			</Note>
			<Panel title={event.title}>
				<PanelBody>
					<dl>
						<DetailRow
							label="Dato"
							value={formatOsloDate(event.eventStart, DATE_PATTERNS.dayMonthYear)}
						/>
						<DetailRow label="Bedrift" value={event.hostingCompanyName} />
						<DetailRow label="Sted" value={event.location} />
						<DetailRow label="Oppmøte" value={formatTurnout(event.importedTurnout ?? {})} />
					</dl>
				</PanelBody>
			</Panel>
		</div>
	);
}
