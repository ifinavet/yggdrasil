"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { isEventProduct, parseSemesterKey } from "@workspace/shared/products";
import { Badge } from "@workspace/ui/components/badge";
import { TableCell, TableHead } from "@workspace/ui/components/table";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import {
	BulkTaggingToolbar,
	TaggedValueCell,
	TaggingTable,
	useBulkSelection,
} from "@/components/common/bulk-tagging";
import { LIST_CELL, LIST_HEAD } from "@/components/common/table-classes";
import { runProductMutation } from "../notify-product-mutation";
import { getCurrentSemesterKey } from "../semester-select";

export function EventTagging() {
	const [semester, setSemester] = useState(getCurrentSemesterKey);
	const [isUnconfirmedOnly, setIsUnconfirmedOnly] = useState(true);
	const [productId, setProductId] = useState<Id<"products">>();

	const events = useQuery(api.products.tagging.eventsForTagging, parseSemesterKey(semester));
	const products = useQuery(api.products.queries.listActive);
	const assign = useMutation(api.products.tagging.bulkAssignEventProduct);

	const productOptions = (products ?? [])
		.filter(isEventProduct)
		.map((product) => ({ value: product._id, label: product.name }));
	const visible = events?.filter(
		(event) => !isUnconfirmedOnly || event.product === null || event.productGuessed,
	);
	const selection = useBulkSelection<Id<"events">>((visible ?? []).map((event) => event._id));

	const assignSelected = async () => {
		if (!productId) return;
		const assigned = await runProductMutation(
			assign({ eventIds: [...selection.selected], productId }),
			`Produktet er satt på ${selection.selected.size} arrangementer.`,
			"Kunne ikke sette produkt.",
		);
		if (assigned) selection.clear();
	};

	return (
		<div className="space-y-4">
			<BulkTaggingToolbar
				semester={semester}
				onSemesterChange={(key) => {
					setSemester(key);
					selection.clear();
				}}
				isUnconfirmedOnly={isUnconfirmedOnly}
				onUnconfirmedFilterChange={setIsUnconfirmedOnly}
				options={productOptions}
				value={productId}
				onValueChange={setProductId}
				selectLabel="Produkt"
				placeholder="Velg produkt"
				selectClassName="w-72"
				assignLabel="Sett produkt"
				selectedCount={selection.selected.size}
				onAssign={() => void assignSelected()}
			/>

			<TaggingTable
				events={visible}
				selection={selection}
				columnCount={6}
				headerCells={
					<>
						<TableHead className={LIST_HEAD}>Bedrift</TableHead>
						<TableHead className={`${LIST_HEAD} text-right`}>Kapasitet</TableHead>
						<TableHead className={LIST_HEAD}>Produkt</TableHead>
					</>
				}
				renderCells={(event) => (
					<>
						<TableCell className={LIST_CELL}>
							<span className="flex items-center gap-2">
								{event.companyName ?? "Ukjent bedrift"}
								{event.mainSponsor && <Badge variant="outline">Hovedsponsor</Badge>}
							</span>
						</TableCell>
						<TableCell className={`${LIST_CELL} text-right tabular-nums`}>
							{event.participationLimit}
						</TableCell>
						<TaggedValueCell label={event.product?.name} isGuessed={event.productGuessed} />
					</>
				)}
			/>
		</div>
	);
}
