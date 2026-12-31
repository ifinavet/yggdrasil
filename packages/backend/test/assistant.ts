import type { Infer } from "convex/values";
import { strToU8, zipSync } from "fflate";
import { api, internal } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";
import type { actionInput } from "../convex/assistant/schema";
import type { AccessRole } from "../convex/auth/accessRights";
import { asUser, grantRole, insertInternal, insertUser, setup, type TestBackend } from "./fixtures";

type Input = Infer<typeof actionInput>;

export async function insertDocument(
	t: TestBackend,
	title: string,
	text: string,
	overrides: Partial<Doc<"assistantDocuments">> = {},
) {
	await t.run(async (ctx) => {
		const fields = {
			driveId: title,
			area: "boardMeetings" as const,
			title,
			path: "Styremøter/2026",
			url: `https://docs.google.com/document/d/${title}/edit`,
			mimeType: "application/vnd.google-apps.document",
			modifiedAt: Date.parse("2026-11-24T12:00:00Z"),
			hasText: true,
			...overrides,
		};
		const documentId = await ctx.db.insert("assistantDocuments", fields);
		await ctx.db.insert("assistantTexts", { documentId, area: fields.area, content: text });
	});
}

export const buildCodeArchive = (files: Readonly<Record<string, string>>) =>
	zipSync(
		Object.fromEntries(
			Object.entries(files).map(([path, text]) => [`yggdrasil-main/${path}`, strToU8(text)]),
		),
	);

export async function setupIntern() {
	const { t, companyId } = await setup();
	const user = await insertUser(t, "intern@ifinavet.no");
	await grantRole(t, user._id, "internal");
	return { t, companyId, user, intern: asUser(t, user) };
}

export const insertArticle = (t: TestBackend, overrides: Partial<Doc<"resources">> = {}) =>
	t.run((ctx) =>
		ctx.db.insert("resources", {
			title: "Bedpres",
			excerpt: "Slik gjør du",
			content:
				'<h2>Før</h2><p>Bestill mat til 40.</p><h2>Etter</h2><p>Se <a href="https://ifinavet.no/mat">listen</a>.</p>',
			tag: "Guider",
			icon: "book",
			gradient: "blue",
			published: true,
			updatedAt: 1,
			...overrides,
		}),
	);

export async function setupMember(
	t: TestBackend,
	{ position = "Intern", role = "internal" as AccessRole, firstName = "Test" } = {},
) {
	const user = await insertUser(t, `${firstName}-${position}-${role}@ifinavet.no`, { firstName });
	await grantRole(t, user._id, role);
	await insertInternal(t, user._id, position);
	const caller = asUser(t, user);
	const propose = (action: string, input: Input) =>
		caller.mutation(internal.assistant.proposalDrafts.propose, { action, input });
	return {
		...user,
		caller,
		propose,
		async createProposal(action: string, input: Input) {
			const result = await propose(action, input);
			if ("problem" in result) throw new Error(result.problem);
			return result.proposalId;
		},
		async getProblem(action: string, input: Input) {
			const result = await propose(action, input);
			return "problem" in result ? result.problem : null;
		},
		async runAction(action: string, input: Input) {
			const result = await propose(action, input);
			if ("problem" in result) throw new Error(result.problem);
			const { proposalId } = result;
			const proposal = await caller.query(api.assistant.proposals.get, { proposalId });
			await caller.mutation(api.assistant.proposals.confirm, { proposalId });
			return { proposalId, card: proposal?.card };
		},
		undo: (proposalId: Id<"assistantProposals">) =>
			caller.mutation(api.assistant.proposals.undo, { proposalId }),
		get: (proposalId: Id<"assistantProposals">) =>
			caller.query(api.assistant.proposals.get, { proposalId }),
		confirm: (proposalId: Id<"assistantProposals">, cardVersion?: number) =>
			caller.mutation(api.assistant.proposals.confirm, { proposalId, cardVersion }),
		cancel: (proposalId: Id<"assistantProposals">) =>
			caller.mutation(api.assistant.proposals.cancel, { proposalId }),
	};
}
