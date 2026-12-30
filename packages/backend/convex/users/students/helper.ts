import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";

export async function findStudentByUser(ctx: QueryCtx, userId: Id<"users">) {
	return await ctx.db
		.query("students")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}

const MAX_MATCHES = 100;

export async function searchStudents(ctx: QueryCtx, name: string): Promise<Doc<"students">[]> {
	const [first, last] = await Promise.all([
		ctx.db
			.query("users")
			.withSearchIndex("search_firstName", (q) => q.search("firstName", name))
			.take(MAX_MATCHES),
		ctx.db
			.query("users")
			.withSearchIndex("search_lastName", (q) => q.search("lastName", name))
			.take(MAX_MATCHES),
	]);
	const lastNameIds = new Set(last.map(({ _id }) => _id));
	const fullMatches = first.filter(({ _id }) => lastNameIds.has(_id));
	const userIds = new Set([...fullMatches, ...first, ...last].map(({ _id }) => _id));
	const students = await Promise.all([...userIds].map((userId) => findStudentByUser(ctx, userId)));
	return students.filter((student) => student !== null);
}
