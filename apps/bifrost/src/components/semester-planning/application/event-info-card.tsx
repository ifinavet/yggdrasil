"use client";

import {
	ESCAPE_LABELS,
	FOOD_PURCHASER_LABELS,
	formatStudentRange,
	VENUE_LABELS,
} from "@workspace/shared/semester/labels";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { type ReactNode, useState } from "react";
import { ProductName } from "@/components/products/product-name";
import { EditButton, EventInfoForm } from "./edit-details";
import type { Application } from "./model";
import { DetailList } from "./section";

export function EventInfoCard({ application }: Readonly<{ application: Application }>) {
	const [isEditing, setIsEditing] = useState(false);
	const audience = [...application.targetDegrees, ...application.targetStudyPrograms];

	const items: [string, ReactNode][] = [
		["Type", <ProductName key="type" row={application} />],
		["Studenter", formatStudentRange(application.minStudents, application.maxStudents)],
		["Sted", VENUE_LABELS[application.venue]],
		["Escape", ESCAPE_LABELS[application.wantsToUseEscape]],
		["Mat og drikke", application.foodAndDrinks ? "Ja" : "Nei"],
		[
			"Innkjøp",
			application.foodAndDrinks ? FOOD_PURCHASER_LABELS[application.foodPurchasedBy] : "–",
		],
	];
	if (audience.length > 0) items.push(["Målgruppe", audience.join(", ")]);

	const aside = <EditButton isEditing={isEditing} onEditingChange={setIsEditing} />;
	if (isEditing)
		return (
			<Panel title="Søknaden" aside={aside}>
				<PanelBody>
					<EventInfoForm application={application} onClose={() => setIsEditing(false)} />
				</PanelBody>
			</Panel>
		);
	return (
		<Panel title="Søknaden" aside={aside}>
			<PanelBody>
				<p className="text-base leading-relaxed break-words whitespace-pre-line">
					{application.description}
				</p>
				<div className="mt-4 border-t pt-4">
					<DetailList columns={2} items={items} />
				</div>
				{application.additionalInfo && (
					<div className="mt-3 text-caption">
						<p className="font-medium">Annet fra bedriften</p>
						<p className="mt-1 break-words whitespace-pre-line text-muted-foreground">
							{application.additionalInfo}
						</p>
					</div>
				)}
			</PanelBody>
		</Panel>
	);
}
