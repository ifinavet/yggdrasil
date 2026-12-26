"use client";

import { type SemesterRef, semesterKey, semesterLabel } from "@workspace/shared/products";
import { SEMESTER_LABEL } from "@workspace/shared/semester/labels";
import { getEventSemester, isSemesterRunning } from "@workspace/shared/time";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";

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
		<Select value={value} onValueChange={onChange}>
			<SelectTrigger className="w-[200px]" aria-label={SEMESTER_LABEL}>
				<SelectValue placeholder="Velg et semester" />
			</SelectTrigger>
			<SelectContent>
				{semesters.map((semester) => (
					<SelectItem key={semesterKey(semester)} value={semesterKey(semester)}>
						{optionLabel(semester, currentKey)}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}
