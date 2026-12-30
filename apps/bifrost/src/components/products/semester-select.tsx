"use client";

import {
	buildSemesterKey,
	formatSemesterLabel,
	type SemesterRef,
} from "@workspace/shared/products";
import { SEMESTER_LABEL } from "@workspace/shared/semester/labels";
import { getEventSemester, isSemesterRunning } from "@workspace/shared/time";
import { OptionSelect } from "@workspace/ui/components/option-select";

export function getCurrentSemester(): SemesterRef {
	return getEventSemester(Date.now());
}

export function getCurrentSemesterKey() {
	return buildSemesterKey(getCurrentSemester());
}

function formatOptionLabel(semester: SemesterRef, currentKey: string) {
	const label = formatSemesterLabel(semester);
	const running = buildSemesterKey(semester) === currentKey && isSemesterRunning(Date.now());
	return running ? `${label} (pågår)` : label;
}

export function SemesterSelect({
	semesters,
	value,
	onChange,
}: Readonly<{
	semesters: readonly SemesterRef[];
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
