import { semesterLabel } from "@workspace/shared/products";
import {
	currentAndNextTerm,
	isSameSemester,
	osloToday,
	SEMESTER_BY_TERM,
	type SemesterRef,
} from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { MutationCtx } from "../functions";
import { semesterTerm } from "../semesterPlanning/schema";
import { findOrInsertSemester } from "../semesterPlanning/semesters/helper";

export const semesterChoice = v.object({ year: v.number(), term: semesterTerm });

export async function semesterFields(ctx: MutationCtx, choice: SemesterRef) {
	const choices = currentAndNextTerm(osloToday(Date.now()));
	if (!choices.some((term) => isSameSemester(term, choice)))
		throw new ConvexError("Velg dette eller neste semester.");
	return {
		semesterId: await findOrInsertSemester(ctx, choice),
		title: `Opptak - ${semesterLabel({ semester: SEMESTER_BY_TERM[choice.term], year: choice.year })}`,
	};
}
