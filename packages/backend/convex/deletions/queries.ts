import { paginationOptsValidator } from "convex/server";
import { adminRoles, requireRole } from "../auth/accessRights";
import { query } from "../functions";
import { fullName } from "../semesterPlanning/applications/helper";
import { deletedRows } from "./rules";

export const deletedCompanies = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		await requireRole(ctx, adminRoles);
		const deletions = await ctx.db
			.query("deletions")
			.withIndex("by_kind_and_undoneAt_and_deletedAt", (q) =>
				q.eq("kind", "company").eq("undoneAt", undefined),
			)
			.order("desc")
			.paginate(paginationOpts);
		const page = await Promise.all(
			deletions.page.map(async (deletion) => {
				const [companies, actor] = await Promise.all([
					deletedRows(ctx, deletion, "companies"),
					ctx.db.get(deletion.actor),
				]);
				return companies.map(({ name, orgNumber }) => ({
					deletionId: deletion._id,
					name,
					orgNumber,
					deletedAt: deletion.deletedAt,
					deletedBy: actor ? fullName(actor) : "Ukjent bruker",
				}));
			}),
		);
		return { ...deletions, page: page.flat() };
	},
});
