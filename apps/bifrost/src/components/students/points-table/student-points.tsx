"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation, useQuery } from "convex/react";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";
import BaseDataTable from "@/components/common/tables/data-table";
import { createColumns } from "./columns";

export default function StudentPoints({ student_id }: Readonly<{ student_id: Id<"students"> }>) {
	const points = useQuery(api.points.queries.getByStudentId, { id: student_id });
	const deletePoint = useMutation(api.points.mutations.remove);

	const undoableDelete = useUndoableDelete();
	const posthog = usePostHog();

	if (!points) {
		return <div>Loading...</div>;
	}

	const handleDeletePoint = (pointId: Id<"points">) =>
		undoableDelete("Prikken er fjernet", () => deletePoint({ id: pointId }))
			.then(() => {
				posthog.capture("bifrost-point_deleted", {
					point_id: pointId,
					student_id: student_id,
				});
			})
			.catch((error) => {
				toast.error("Oi! Det opstod en feil! Prøv igjen senere", {
					description: error.message,
				});
			});

	const columns = createColumns((pointsId) => void handleDeletePoint(pointsId));
	const data = points.map((point) => ({
		pointId: point._id,
		severity: point.severity,
		reason: point.reason,
		eventId: point.eventId,
		awardedTime: new Date(point._creationTime),
	}));

	return (
		<BaseDataTable
			columns={columns}
			data={data}
			emptyMessage="Ingen prikker funnet"
			styles={{ container: "overflow-clip rounded-md border" }}
		/>
	);
}
