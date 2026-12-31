"use client";

import { buildSemesterKey } from "@workspace/shared/products";
import { SEMESTER_LABEL } from "@workspace/shared/semester/labels";
import {
	type CalendarSemester,
	formatSemesterLabel,
	getEventSemester,
	isSemesterRunning,
} from "@workspace/shared/time";
import { OptionSelect } from "@workspace/ui/components/option-select";

export function getCurrentSemester(): CalendarSemester {
	return getEventSemester(Date.now());
}

export function getCurrentSemesterKey() {
	return buildSemesterKey(getCurrentSemester());
}

function formatOptionLabel(semester: CalendarSemester, currentKey: string) {
	const label = formatSemesterLabel(semester);
	const isRunning = buildSemesterKey(semester) === currentKey && isSemesterRunning(Date.now());
	return isRunning ? `${label} (pågår)` : label;
}

export function SemesterSelect({
	semesters,
	value,
	onChange,
}: Readonly<{
	semesters: readonly CalendarSemester[];
	value: string;
	onChange: (key: string) => void;
}>) {
	const currentKey = getCurrentSemesterKey();

	return (
		<OptionSelect
			value={value}
			onChange={onChange}
			options={semesters.map((semester) => buildSemesterKey(semester))}
			optionLabel={(key) => {
				const semester = semesters.find((candidate) => buildSemesterKey(candidate) === key);
				return semester && formatOptionLabel(semester, currentKey);
			}}
			placeholder="Velg et semester"
			aria-label={SEMESTER_LABEL}
			className="w-[200px]"
		/>
	);
}
