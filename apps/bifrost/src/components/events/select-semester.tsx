"use client";

import type { api } from "@workspace/backend/convex/api";
import { getEventSemester, isEventSemester } from "@workspace/shared/time";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { type Preloaded, usePreloadedQuery } from "convex/react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { useSelectedEventsStore } from "@/lib/stores/selected-events";

export default function SelectSemester(
	props: Readonly<{
		preloadedPossibleSemesters: Preloaded<typeof api.events.queries.getPossibleSemesters>;
	}>,
) {
	const router = useRouter();
	const path = usePathname();
	const searchParams = useSearchParams();

	const clearEvents = useSelectedEventsStore((state) => state.clearEvents);

	const semesters = usePreloadedQuery(props.preloadedPossibleSemesters);

	const updateSemester = useCallback(
		(semester: string, year: number) => {
			const params = new URLSearchParams(searchParams);
			params.set("semester", semester);
			params.set("year", year.toString());
			return params.toString();
		},
		[searchParams],
	);

	const current = getEventSemester(Date.now());
	const year = Number.parseInt(searchParams.get("year") ?? "", 10) || current.year;
	const selectedSemester = searchParams.get("semester");
	const semester = isEventSemester(selectedSemester) ? selectedSemester : current.semester;

	return (
		<OptionSelect
			value={`${year} ${semester}`}
			onChange={(value) => {
				const parts = value.split(" ");
				const semesterPart = parts[1];
				const yearPart = parts[0];

				clearEvents();

				if (semesterPart && yearPart) {
					router.push(`${path}?${updateSemester(semesterPart, Number.parseInt(yearPart, 10))}`);
				}
			}}
			options={semesters?.map(({ year, semester }) => `${year} ${semester}`) ?? []}
			placeholder="Velg et semester"
			className="w-fit"
		/>
	);
}
