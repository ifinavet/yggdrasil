"use client";

import { type SemesterRef, semesterKey, semesterLabel } from "@workspace/shared/products";
import { SEMESTER_LABEL } from "@workspace/shared/semester/labels";
import { getEventSemester, isSemesterRunning } from "@workspace/shared/time";
import { OptionSelect } from "@workspace/ui/components/option-select";

export function currentSemester(): SemesterRef {
	return getEventSemester(Date.now());
}

export function currentSemesterKey() {
	return semesterKey(currentSemester());
}

function optionLabel(semester: SemesterRef, currentKey: string) {
	const label = semesterLabel(semester);
	const running = semesterKey(semester) === currentKey && isSemesterRunning(Date.now());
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
	const currentKey = currentSemesterKey();

	return (
		<OptionSelect
			value={value}
			onChange={onChange}
			options={semesters.map((semester) => semesterKey(semester))}
			optionLabel={(key) => {
				const semester = semesters.find((candidate) => semesterKey(candidate) === key);
				return semester && optionLabel(semester, currentKey);
			}}
			placeholder="Velg et semester"
			aria-label={SEMESTER_LABEL}
			className="w-[200px]"
		/>
	);
}
