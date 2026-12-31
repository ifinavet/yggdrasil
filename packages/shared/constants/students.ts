import type { RefinementCtx } from "zod";
import { clamp } from "../utils/clamp";
import { DEGREE_TYPES, DEGREE_YEARS, type Degree, NEXT_DEGREE } from "./degrees";
import { PROGRAM_DEGREES, STUDY_PROGRAMS, type StudyProgram } from "./programs";

export function isStudyProgram(program: string): program is StudyProgram {
	return (STUDY_PROGRAMS as readonly string[]).includes(program);
}

export function listDegrees(program: string): readonly Degree[] {
	return isStudyProgram(program) ? PROGRAM_DEGREES[program] : DEGREE_TYPES;
}

export function findProgramDegree(program: string, degree: Degree) {
	const programDegrees = listDegrees(program);
	return programDegrees.includes(degree) ? degree : (programDegrees[0] as Degree);
}

export function clampStudyYear(degree: Degree, year: number) {
	const { first, last } = DEGREE_YEARS[degree];
	return clamp(year, first, last);
}

export function listYears(degree: Degree) {
	const { first, last } = DEGREE_YEARS[degree];
	return Array.from({ length: last - first + 1 }, (_, index) => first + index);
}

export type StudentProfile = { studyProgram: string; degree: Degree; year: number };

export function calculateNextStudy({ studyProgram, degree, year }: StudentProfile): StudentProfile {
	const next = findProgramDegree(studyProgram, NEXT_DEGREE[degree] ?? degree);
	return { studyProgram, degree: next, year: clampStudyYear(next, year + 1) };
}

export function findStudentProfileIssue({ studyProgram, degree, year }: StudentProfile) {
	if (!isStudyProgram(studyProgram)) {
		return { field: "studyProgram", message: "Velg et studieprogram fra listen." } as const;
	}
	if (!listDegrees(studyProgram).includes(degree)) {
		return { field: "degree", message: `${studyProgram} tilbys ikke som ${degree}.` } as const;
	}
	if (!listYears(degree).includes(year)) {
		const { first, last } = DEGREE_YEARS[degree];
		return {
			field: "year",
			message: `År må være mellom ${first} og ${last} for ${degree}.`,
		} as const;
	}
	return null;
}

export function refineStudentProfile(profile: StudentProfile, ctx: RefinementCtx) {
	const issue = findStudentProfileIssue(profile);
	if (issue) ctx.addIssue({ code: "custom", path: [issue.field], message: issue.message });
}
