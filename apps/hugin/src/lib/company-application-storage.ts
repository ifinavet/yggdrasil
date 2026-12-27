import { z } from "zod";
import { applicationDraftSchema } from "./company-application";
import { readJson, removeItem, writeJson } from "./guarded-storage";

const DRAFT_KEY = "hugin.company-application.drafts.v2";
const LEGACY_DRAFT_KEY = "hugin.company-application.draft.v1";

const storedDraftSchema = z.object({
	semesterId: z.string(),
	submissionId: z.string(),
	values: applicationDraftSchema,
});

export type StoredDraft = z.infer<typeof storedDraftSchema>;

const storedDraftsSchema = z.object({
	lastSemesterId: z.string(),
	drafts: z.record(z.string(), storedDraftSchema),
});

export function newSubmissionId(): string {
	return crypto.randomUUID();
}

const local = () => window.localStorage;

function readStoredDrafts(): z.infer<typeof storedDraftsSchema> | null {
	const stored = storedDraftsSchema.safeParse(readJson(local, DRAFT_KEY));
	if (stored.success) return stored.data;
	const legacy = storedDraftSchema.safeParse(readJson(local, LEGACY_DRAFT_KEY));
	if (!legacy.success) return null;
	return {
		lastSemesterId: legacy.data.semesterId,
		drafts: { [legacy.data.semesterId]: legacy.data },
	};
}

export function storedDraftSemesterId(): string | null {
	return readStoredDrafts()?.lastSemesterId ?? null;
}

export function loadDraft(semesterId: string): StoredDraft | null {
	const stored = readStoredDrafts();
	if (!stored) return null;
	const own = stored.drafts[semesterId];
	if (own) return own;
	const last = stored.drafts[stored.lastSemesterId];
	if (!last) return null;
	return {
		semesterId,
		submissionId: newSubmissionId(),
		values: { ...last.values, availableDates: [] },
	};
}

export function saveDraft(draft: StoredDraft): void {
	const drafts = readStoredDrafts()?.drafts ?? {};
	const saved = writeJson(local, DRAFT_KEY, {
		lastSemesterId: draft.semesterId,
		drafts: { ...drafts, [draft.semesterId]: draft },
	});
	if (saved) removeItem(local, LEGACY_DRAFT_KEY);
}

export function clearDraft(semesterId: string): void {
	const stored = readStoredDrafts();
	const drafts = { ...stored?.drafts };
	delete drafts[semesterId];
	const remaining = Object.keys(drafts);
	removeItem(local, LEGACY_DRAFT_KEY);
	if (!stored || remaining.length === 0) {
		removeItem(local, DRAFT_KEY);
		return;
	}
	writeJson(local, DRAFT_KEY, {
		lastSemesterId: remaining.includes(stored.lastSemesterId)
			? stored.lastSemesterId
			: (remaining[0] as string),
		drafts,
	});
}
