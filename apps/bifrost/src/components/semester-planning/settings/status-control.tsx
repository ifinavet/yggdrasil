"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Switch } from "@workspace/ui/components/switch";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

type Status = Doc<"semesters">["status"];

function formatStatusMessage(from: Status, to: Status): string {
	if (to === "open") return "Semesteret er åpnet for søknader.";
	if (to === "closed") return "Semesteret er låst.";
	return from === "closed"
		? "Semesteret er låst opp som utkast."
		: "Semesteret tar ikke lenger imot søknader.";
}

function formatStatusHelp(semester: Doc<"semesters">) {
	if (semester.status === "open") return "Skjemaet på Hugin tar imot søknader";
	if (semester.status === "closed") return "Semesteret er over og låst";
	if (!semester.applicationDeadline) return "Sett søknadsfrist først";
	return "Ikke åpnet for søknader ennå";
}

export function StatusControl({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const setStatus = useMutation(api.semesterPlanning.semesters.mutations.setStatus);
	const [pending, setPending] = useState(false);
	const isOpen = semester.status === "open";

	async function change(status: Status) {
		if (status === semester.status || pending) return;
		setPending(true);
		try {
			await setStatus({ semesterId: semester._id, status });
			toast.success(formatStatusMessage(semester.status, status));
		} catch (error) {
			toast.error("Kunne ikke endre status", {
				description: getConvexErrorMessage(error, "Prøv igjen."),
			});
		} finally {
			setPending(false);
		}
	}

	return (
		<Box tone="plain" className="flex items-center justify-between gap-3 p-3">
			<div className="min-w-0">
				<p id="semester-status-label" className="text-sm font-medium">
					Åpne for søknader
				</p>
				<p className="text-xs text-muted-foreground">{formatStatusHelp(semester)}</p>
			</div>
			{semester.status === "closed" ? (
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={pending}
					onClick={() => void change("draft")}
				>
					Lås opp
				</Button>
			) : (
				<Switch
					checked={isOpen}
					aria-labelledby="semester-status-label"
					disabled={pending || (!isOpen && !semester.applicationDeadline)}
					onCheckedChange={(open) => void change(open ? "open" : "draft")}
				/>
			)}
		</Box>
	);
}
