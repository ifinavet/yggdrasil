import {
	formatSemesterLabel,
	getOsloDay,
	getTermPair,
	isSameSemester,
	SEMESTER_BY_TERM,
	type SemesterRef,
} from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { MutationCtx } from "../functions";
import { semesterTerm } from "../semesterPlanning/schema";
import { findOrInsertSemester } from "../semesterPlanning/semesters/helper";

export const semesterChoice = v.object({ year: v.number(), term: semesterTerm });

export async function buildSemesterFields(ctx: MutationCtx, semesterRef: SemesterRef) {
	const allowedSemesters = getTermPair(getOsloDay(Date.now()));
	if (!allowedSemesters.some((term) => isSameSemester(term, semesterRef)))
		throw new ConvexError("Velg dette eller neste semester.");
	return {
		semesterId: await findOrInsertSemester(ctx, semesterRef),
		title: `Opptak - ${formatSemesterLabel({ semester: SEMESTER_BY_TERM[semesterRef.term], year: semesterRef.year })}`,
	};
}
