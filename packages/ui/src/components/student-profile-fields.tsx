"use client";

import { type FormField, LabeledField } from "@workspace/ui/components/form-fields";
import { OptionSelect } from "@workspace/ui/components/option-select";
import {
	type Degree,
	listDegrees,
	pickFittingDegree,
	clampStudyYear,
	STUDY_PROGRAMS,
	listYears,
} from "@workspace/shared/constants";

type ProfileField<T> = {
	state: {
		value: T;
		meta?: FormField<T>["state"]["meta"];
	};
	handleChange: (value: T) => void;
	handleBlur?: () => void;
};

const PRISTINE = { isTouched: false, isValid: true, errors: [] };

export function StudentProfileFields<T extends string>({
	studyProgram,
	degree,
	year,
}: Readonly<{
	studyProgram: ProfileField<T>;
	degree: ProfileField<Degree>;
	year: ProfileField<number>;
}>) {
	const fields = [
		{
			key: "program",
			label: "Studieprogram",
			field: studyProgram,
			options: STUDY_PROGRAMS,
			change: (value: string) => {
				const nextDegree = pickFittingDegree(value, degree.state.value);
				studyProgram.handleChange(value as T);
				degree.handleChange(nextDegree);
				year.handleChange(clampStudyYear(nextDegree, year.state.value));
			},
		},
		{
			key: "degree",
			label: "Grad",
			field: degree,
			options: listDegrees(studyProgram.state.value),
			change: (value: string) => {
				const nextDegree = value as Degree;
				degree.handleChange(nextDegree);
				year.handleChange(clampStudyYear(nextDegree, year.state.value));
			},
		},
		{
			key: "year",
			label: "Studieår",
			field: year,
			options: listYears(degree.state.value),
			change: (value: string) => year.handleChange(Number(value)),
		},
	];
	return (
		<div className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2">
			{fields.map(({ key, label, field, options, change }) => {
				const { value, meta = PRISTINE } = field.state;
				return (
					<LabeledField
						key={key}
						field={{ state: { meta } }}
						label={label}
						fieldClassName={key === "program" ? "sm:col-span-2" : undefined}
					>
						{(control) => (
							<OptionSelect
								{...control}
								key={options.join()}
								value={String(value)}
								options={options.map(String)}
								onBlur={field.handleBlur}
								onChange={change}
							/>
						)}
					</LabeledField>
				);
			})}
		</div>
	);
}
