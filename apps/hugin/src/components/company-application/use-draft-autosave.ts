import { useCallback, useEffect, useRef } from "react";
import { type StoredDraft, saveDraft } from "@/lib/company-application-storage";

const SAVE_DELAY_MS = 400;

export function useDraftAutosave(
	draft: StoredDraft,
	sent: { readonly current: boolean },
): () => void {
	const latest = useRef(draft);
	latest.current = draft;

	const flush = useCallback(() => {
		if (!sent.current) saveDraft(latest.current);
	}, [sent]);

	useEffect(() => {
		if (sent.current) return;
		const timer = window.setTimeout(() => {
			if (!sent.current) saveDraft(draft);
		}, SAVE_DELAY_MS);
		return () => window.clearTimeout(timer);
	}, [draft, sent]);

	useEffect(() => {
		window.addEventListener("pagehide", flush);
		return () => {
			window.removeEventListener("pagehide", flush);
			flush();
		};
	}, [flush]);

	return flush;
}
