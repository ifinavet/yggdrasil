import { getLocalStorage, readJson, removeItem, writeJson } from "../guarded-storage";
import { type OrderFormValues, orderFormValuesSchema } from "./form-values";

const ORDER_DRAFT_KEY = "hugin.job-listing-order.draft.v1";

export function buildDraftSnapshot(values: OrderFormValues): OrderFormValues {
	return { ...values, confirmAmount: false, website: "" };
}

export function parseDraft(stored: unknown): OrderFormValues | null {
	const result = orderFormValuesSchema.safeParse(stored);
	return result.success ? buildDraftSnapshot(result.data) : null;
}

export function loadDraft(): OrderFormValues | null {
	return parseDraft(readJson(getLocalStorage, ORDER_DRAFT_KEY));
}

export function saveDraft(values: OrderFormValues) {
	writeJson(getLocalStorage, ORDER_DRAFT_KEY, buildDraftSnapshot(values));
}

export function clearDraft() {
	removeItem(getLocalStorage, ORDER_DRAFT_KEY);
}
