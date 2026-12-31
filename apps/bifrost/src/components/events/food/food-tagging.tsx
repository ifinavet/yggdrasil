"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { parseSemesterKey } from "@workspace/shared/products";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Badge } from "@workspace/ui/components/badge";
import { TableCell, TableHead } from "@workspace/ui/components/table";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import {
	BulkTaggingToolbar,
	TaggingTable,
	useBulkSelection,
} from "@/components/common/bulk-tagging";
import { LIST_CELL, LIST_HEAD } from "@/components/common/table-classes";
import { runProductMutation } from "@/components/products/notify-product-mutation";
import { getCurrentSemesterKey } from "@/components/products/semester-select";
import { FoodItemSelect, useFoodItemOptions } from "./food-item-select";

export function FoodTagging() {
	const [semester, setSemester] = useState(getCurrentSemesterKey);
	const [isMissingOnly, setIsMissingOnly] = useState(true);
	const [foodItem, setFoodItem] = useState<Id<"foodItems">>();
	const foodOptions = useFoodItemOptions() ?? [];

	const events = useQuery(api.events.food.listFoodTaggingEvents, parseSemesterKey(semester));
	const assign = useMutation(api.events.food.bulkAssignFoodItem);

	const visible = events?.filter((event) => !isMissingOnly || event.foodItem === null);
	const selection = useBulkSelection<Id<"events">>((visible ?? []).map((event) => event._id));

	const assignSelected = async () => {
		if (!foodItem) return;
		const isAssigned = await runProductMutation(
			assign({ eventIds: [...selection.selected], foodItem }),
			`Maten er satt på ${selection.selected.size} arrangementer.`,
			"Kunne ikke sette mat.",
		);
		if (isAssigned) selection.clear();
	};

	const assignFoodItem = async (eventId: Id<"events">, foodItemId: Id<"foodItems">) => {
		try {
			await assign({ eventIds: [eventId], foodItem: foodItemId });
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke sette mat."));
		}
	};

	return (
		<div className="space-y-4">
			<BulkTaggingToolbar
				semester={semester}
				onSemesterChange={(key) => {
					setSemester(key);
					selection.clear();
				}}
				isUnconfirmedOnly={isMissingOnly}
				onUnconfirmedFilterChange={setIsMissingOnly}
				unconfirmedLabel="Bare umerkede"
				options={foodOptions.map(({ id, label }) => ({ value: id, label }))}
				value={foodItem}
				onValueChange={setFoodItem}
				selectLabel="Mat"
				placeholder="Velg mat"
				selectClassName="w-60"
				assignLabel="Sett mat"
				selectedCount={selection.selected.size}
				onAssign={() => void assignSelected()}
			/>

			<TaggingTable
				events={visible}
				selection={selection}
				columnCount={5}
				headerCells={
					<>
						<TableHead className={LIST_HEAD}>Bedrift</TableHead>
						<TableHead className={LIST_HEAD}>Mat</TableHead>
					</>
				}
				renderTitle={(event) => (
					<span className="flex items-center gap-2">
						{event.title}
						{!event.published && <Badge variant="outline">Upublisert</Badge>}
					</span>
				)}
				renderCells={(event) => (
					<>
						<TableCell className={LIST_CELL}>{event.companyName ?? "Ukjent bedrift"}</TableCell>
						<TableCell className={LIST_CELL}>
							<FoodItemSelect
								canCreate
								value={event.foodItem ?? undefined}
								onChange={(foodItemId) => void assignFoodItem(event._id, foodItemId)}
								className="w-56"
							/>
						</TableCell>
					</>
				)}
			/>
		</div>
	);
}
