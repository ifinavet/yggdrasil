import { z } from "zod";
import { applicationDraftSchema } from "./company-application";
import { getLocalStorage, readJson, removeItem, writeJson } from "./guarded-storage";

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

export function createSubmissionId(): string {
	return crypto.randomUUID();
}

function readStoredDrafts(): z.infer<typeof storedDraftsSchema> | null {
	const stored = storedDraftsSchema.safeParse(readJson(getLocalStorage, DRAFT_KEY));
	if (stored.success) return stored.data;
	const legacyDraft = storedDraftSchema.safeParse(readJson(getLocalStorage, LEGACY_DRAFT_KEY));
	if (!legacyDraft.success) return null;
	return {
		lastSemesterId: legacyDraft.data.semesterId,
		drafts: { [legacyDraft.data.semesterId]: legacyDraft.data },
	};
}

export function loadDraftSemesterId(): string | null {
	return readStoredDrafts()?.lastSemesterId ?? null;
}

export function loadDraft(semesterId: string): StoredDraft | null {
	const stored = readStoredDrafts();
	if (!stored) return null;
	const semesterDraft = stored.drafts[semesterId];
	if (semesterDraft) return semesterDraft;
	const lastDraft = stored.drafts[stored.lastSemesterId];
	if (!lastDraft) return null;
	return {
		semesterId,
		submissionId: createSubmissionId(),
		values: { ...lastDraft.values, availableDates: [] },
	};
}

export function saveDraft(draft: StoredDraft): void {
	const drafts = readStoredDrafts()?.drafts ?? {};
	const isSaved = writeJson(getLocalStorage, DRAFT_KEY, {
		lastSemesterId: draft.semesterId,
		drafts: { ...drafts, [draft.semesterId]: draft },
	});
	if (isSaved) removeItem(getLocalStorage, LEGACY_DRAFT_KEY);
}

export function clearDraft(semesterId: string): void {
	const stored = readStoredDrafts();
	const drafts = { ...stored?.drafts };
	delete drafts[semesterId];
	const remaining = Object.keys(drafts);
	removeItem(getLocalStorage, LEGACY_DRAFT_KEY);
	if (!stored || remaining.length === 0) {
		removeItem(getLocalStorage, DRAFT_KEY);
		return;
	}
	writeJson(getLocalStorage, DRAFT_KEY, {
		lastSemesterId: remaining.includes(stored.lastSemesterId)
			? stored.lastSemesterId
			: (remaining[0] as string),
		drafts,
	});
}
