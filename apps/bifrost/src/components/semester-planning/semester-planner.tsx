"use client";

import { api } from "@workspace/backend/convex/api";
import { SEMESTER_LABEL, semesterName } from "@workspace/shared/semester/labels";
import { Button } from "@workspace/ui/components/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { Tabs, TabsList, TabsTrigger } from "@workspace/ui/components/tabs";
import { type Preloaded, usePreloadedQuery, useQuery } from "convex/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { ApplicationsTab } from "./applications-tab";
import { DistributionTab } from "./distribution-tab";
import { PlanTab } from "./plan-tab";
import { SemesterActionsSlot } from "./semester-actions";
import { type SemesterOption, semesterOptions } from "./semester-options";
import { FirstSemester, SettingsTab } from "./settings-tab";

const TABS = [
	{ value: "plan", label: "Plan", editorOnly: false },
	{ value: "fordeling", label: "Fordeling", editorOnly: true },
	{ value: "soknader", label: "Søknader", editorOnly: true },
	{ value: "innstillinger", label: "Innstillinger", editorOnly: true },
] as const;
type Tab = (typeof TABS)[number]["value"];

function defaultOption(options: SemesterOption[]) {
	const planned = options.filter((option) => option.semester);
	return planned.find((option) => option.semester?.status === "open") ?? planned[0];
}

export function SemesterPlanner({
	preloadedSemesters,
	preloadedPast,
	canEdit,
}: Readonly<{
	preloadedSemesters: Preloaded<typeof api.semesterPlanning.semesters.queries.list>;
	preloadedPast: Preloaded<typeof api.semesterPlanning.semesters.queries.listPast>;
	canEdit: boolean;
}>) {
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const [actionsSlot, setActionsSlot] = useState<HTMLDivElement | null>(null);

	const semesters = usePreloadedQuery(preloadedSemesters);
	const options = semesterOptions(semesters, usePreloadedQuery(preloadedPast));
	const selected =
		options.find((option) => option.key === searchParams.get("semester")) ?? defaultOption(options);
	const semester = selected?.semester;

	const tabs = TABS.filter((tab) => (canEdit && semester) || !tab.editorOnly);
	const requestedTab = searchParams.get("tab");
	const tab = tabs.find((item) => item.value === requestedTab)?.value ?? tabs[0]?.value;

	const applicationCount = useQuery(
		api.semesterPlanning.applications.queries.listForSemester,
		canEdit && semester ? { semesterId: semester._id } : "skip",
	)?.length;

	const navigate = useCallback(
		(changes: { semester?: string; tab?: Tab }) => {
			const params = new URLSearchParams(searchParams);
			if (changes.semester) params.set("semester", changes.semester);
			if (changes.tab) params.set("tab", changes.tab);
			router.replace(`${pathname}?${params.toString()}`, { scroll: false });
		},
		[pathname, router, searchParams],
	);

	if (!selected) {
		return canEdit ? (
			<FirstSemester
				existing={semesters}
				onCreated={(semester) => navigate({ semester, tab: "innstillinger" })}
			/>
		) : (
			<div className="rounded-lg border bg-card px-4 py-14 text-center">
				<p className="font-semibold">Ingen semestre ennå</p>
				<p className="mt-1 text-sm text-muted-foreground">
					Bedriftskontakten oppretter semesteret i Bifrost.
				</p>
			</div>
		);
	}

	const index = options.indexOf(selected);
	const previous = options[index + 1];
	const next = options[index - 1];

	return (
		<SemesterActionsSlot.Provider value={actionsSlot}>
			<div className="flex flex-wrap items-center gap-3">
				<div className="flex items-center gap-1">
					<Button
						type="button"
						variant="outline"
						size="icon"
						aria-label="Forrige semester"
						disabled={!previous}
						onClick={() => previous && navigate({ semester: previous.key })}
					>
						<ChevronLeft aria-hidden />
					</Button>
					<Select value={selected.key} onValueChange={(value) => navigate({ semester: value })}>
						<SelectTrigger className="min-w-[150px]" aria-label={SEMESTER_LABEL}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{options.map(({ key, term, year }) => (
								<SelectItem key={key} value={key}>
									{semesterName(term, year)}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button
						type="button"
						variant="outline"
						size="icon"
						aria-label="Neste semester"
						disabled={!next}
						onClick={() => next && navigate({ semester: next.key })}
					>
						<ChevronRight aria-hidden />
					</Button>
				</div>

				{tabs.length > 1 && (
					<Tabs
						value={tab}
						onValueChange={(value) => navigate({ tab: value as Tab })}
						className="max-w-full min-w-0"
					>
						<TabsList className="max-w-full overflow-x-auto">
							{tabs.map((item) => (
								<TabsTrigger
									key={item.value}
									value={item.value}
									className="px-2 text-muted-foreground data-[state=active]:text-foreground data-[state=active]:shadow-[0_1px_3px_rgb(0_0_0/0.1)] sm:px-3"
								>
									{item.label}
									{item.value === "soknader" && !!applicationCount && (
										<span className="rounded-full bg-primary-light px-1.5 text-xs text-primary tabular-nums">
											{applicationCount}
										</span>
									)}
								</TabsTrigger>
							))}
						</TabsList>
					</Tabs>
				)}

				<div
					ref={setActionsSlot}
					className="flex min-w-0 flex-wrap items-center gap-3 sm:min-w-fit sm:flex-1 sm:justify-end"
				/>
			</div>

			{tab === "plan" && <PlanTab key={selected.key} option={selected} canEdit={canEdit} />}
			{tab === "fordeling" && semester && <DistributionTab semester={semester} />}
			{tab === "soknader" && semester && <ApplicationsTab semester={semester} />}
			{tab === "innstillinger" && semester && (
				<SettingsTab
					semester={semester}
					existing={semesters}
					onCreated={(semester) => navigate({ semester, tab: "innstillinger" })}
				/>
			)}
		</SemesterActionsSlot.Provider>
	);
}
