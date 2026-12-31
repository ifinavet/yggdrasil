import type { api } from "@workspace/backend/convex/api";
import { ORGANIZER_ROLE_LABELS, ORGANIZER_ROLES } from "@workspace/shared/constants";
import { formatNokFromOre } from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { formatList } from "@workspace/shared/utils";
import { DetailRow } from "@workspace/ui/components/detail-row";
import { Note } from "@workspace/ui/components/note";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import type { FunctionReturnType } from "convex/server";
import { formatTurnout } from "../overview/sections";

export function ArchivedEventDetails({
	event,
}: Readonly<{ event: FunctionReturnType<typeof api.events.queries.getEvent> }>) {
	const organizerRows = ORGANIZER_ROLES.map((role) => ({
		label: ORGANIZER_ROLE_LABELS[role],
		names: event.importedOrganizers
			.filter((organizer) => organizer.role === role)
			.map(({ name }) => name),
	})).filter(({ names }) => names.length > 0);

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
						{event.product && (
							<DetailRow
								label="Produkt"
								value={`${event.product.name}${event.productGuessed ? " (gjettet)" : ""}`}
							/>
						)}
						{event.product?.unitPriceOre !== undefined && (
							<DetailRow
								label="Pris eks. mva., for det meste listepris"
								value={formatNokFromOre(event.product.unitPriceOre)}
							/>
						)}
						<DetailRow label="Sted" value={event.location} />
						{organizerRows.map(({ label, names }) => (
							<DetailRow key={label} label={label} value={formatList(names)} />
						))}
						<DetailRow label="Oppmøte" value={formatTurnout(event.importedTurnout ?? {})} />
					</dl>
				</PanelBody>
			</Panel>
		</div>
	);
}
