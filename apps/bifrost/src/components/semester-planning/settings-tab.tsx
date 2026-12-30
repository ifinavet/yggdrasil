"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { buildPlaceholderKeys } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { useState } from "react";
import { SemesterActions } from "./semester-actions";
import { MONTH_GRID } from "./semester-calendar";
import { ConfirmEmailForm } from "./settings/confirm-email-form";
import { CreateSemesterForm } from "./settings/create-semester-form";
import { DeleteSemesterButton } from "./settings/delete-semester-button";
import { PlanAccessCard } from "./settings/plan-access-card";
import { SemesterDates } from "./settings/semester-dates";
import { SemesterSettingsForm } from "./settings/semester-settings-form";
import { StatusControl } from "./settings/status-control";

const CARD = "gap-4 py-4 sm:py-4.5";
const CARD_PART = "px-4 sm:px-5";

export function SettingsTab({
	semester,
	existing,
	onCreated,
}: Readonly<{
	semester: Doc<"semesters">;
	existing: readonly Doc<"semesters">[];
	onCreated: (semester: Id<"semesters">) => void;
}>) {
	return (
		<>
			<SemesterActions>
				<NewSemesterButton existing={existing} onCreated={onCreated} />
			</SemesterActions>
			<div className="grid items-start gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
				<Card className={CARD}>
					<CardHeader className={CARD_PART}>
						<CardTitle className="text-base">Semester</CardTitle>
					</CardHeader>
					<CardContent className={cn(CARD_PART, "grid gap-3.5")}>
						<StatusControl semester={semester} />
						<SemesterSettingsForm key={semester._id} semester={semester} />
						<DeleteSemesterButton semester={semester} />
					</CardContent>
				</Card>
				<DatesCard semester={semester} />
			</div>
			<Card className={cn(CARD, "mt-4 min-w-0")}>
				<CardHeader className={CARD_PART}>
					<CardTitle className="text-base">Bekreftelses-e-post</CardTitle>
				</CardHeader>
				<CardContent className={CARD_PART}>
					<ConfirmEmailForm key={semester._id} semester={semester} />
				</CardContent>
			</Card>
			<PlanAccessCard className="mt-4" />
		</>
	);
}

function DatesCard({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const data = useQuery(api.semesterPlanning.semesters.queries.get, { semesterId: semester._id });

	return (
		<Card className={cn(CARD, "min-w-0")}>
			<CardHeader className={CARD_PART}>
				<CardTitle className="text-base">Datoer</CardTitle>
			</CardHeader>
			<CardContent className={CARD_PART}>
				<DatesCardBody dates={data?.dates} locked={semester.status === "closed"} />
			</CardContent>
		</Card>
	);
}

function DatesCardBody({
	dates,
	locked,
}: Readonly<{ dates: Doc<"semesterDates">[] | undefined; locked: boolean }>) {
	if (dates === undefined) {
		return (
			<LoadingRegion label="Henter datoer" className={MONTH_GRID}>
				{buildPlaceholderKeys("month", 4).map((key) => (
					<Skeleton key={key} className="h-64" />
				))}
			</LoadingRegion>
		);
	}
	return <SemesterDates dates={dates} locked={locked} />;
}

function NewSemesterButton({
	existing,
	onCreated,
}: Readonly<{
	existing: readonly Doc<"semesters">[];
	onCreated: (semester: Id<"semesters">) => void;
}>) {
	const [open, setOpen] = useState(false);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<Button variant="outline" onClick={() => setOpen(true)}>
				<Plus /> Nytt semester
			</Button>
			<DialogContent className="sm:max-w-md" aria-describedby={undefined}>
				<DialogHeader>
					<DialogTitle>Nytt semester</DialogTitle>
				</DialogHeader>
				<CreateSemesterForm
					existing={existing}
					onCancel={() => setOpen(false)}
					onCreated={(semesterId) => {
						setOpen(false);
						onCreated(semesterId);
					}}
				/>
			</DialogContent>
		</Dialog>
	);
}

export function FirstSemester({
	existing,
	onCreated,
}: Readonly<{
	existing: readonly Doc<"semesters">[];
	onCreated: (semester: Id<"semesters">) => void;
}>) {
	return (
		<Card className="mx-auto w-full max-w-md gap-4 py-4 sm:py-6">
			<CardHeader className="px-4 sm:px-6">
				<CardTitle className="text-base">Opprett det første semesteret</CardTitle>
			</CardHeader>
			<CardContent className="px-4 sm:px-6">
				<CreateSemesterForm existing={existing} onCreated={onCreated} />
			</CardContent>
		</Card>
	);
}
