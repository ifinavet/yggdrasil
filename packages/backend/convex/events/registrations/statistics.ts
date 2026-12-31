import { findDegreeKey } from "@workspace/shared/constants";
import { toBase64 } from "@workspace/shared/utils";
import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { findStudentByUser } from "../../users/students/helper";

export async function getRegistrantStatistics(ctx: QueryCtx, eventId: Id<"events">) {
	const registrations = await ctx.db
		.query("registrations")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.filter((r) => r.eq(r.field("status"), "registered"))
		.collect();

	const students = await Promise.all(
		registrations.map((registration) => findStudentByUser(ctx, registration.userId)),
	);
	const studentCohorts = students
		.filter((student) => student !== null)
		.map((student) => ({
			year: student.year,
			program: student.studyProgram,
			degree: findDegreeKey(student.degree),
		}));

	const result: {
		[degree: string]: {
			[program: string]: {
				[year: number]: number;
			};
		};
	} = {};

	for (const cohort of studentCohorts) {
		const { degree, program, year } = cohort;
		const encodedProgram = toBase64(program);
		result[degree] ??= {};
		result[degree][encodedProgram] ??= {};
		result[degree][encodedProgram][year] ??= 0;

		result[degree][encodedProgram][year]++;
	}

	return result;
}
