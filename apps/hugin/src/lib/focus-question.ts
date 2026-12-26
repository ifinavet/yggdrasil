const CONTROL_SELECTOR =
	'button[role="radio"], button[role="checkbox"], textarea, input:not([tabindex="-1"]), button';
const SCROLL_SETTLE_MS = 400;

export function focusQuestion(form: HTMLElement | null, name: string): void {
	const block = form?.querySelector<HTMLElement>(`[data-question="${name}"]`);
	block?.scrollIntoView({ block: "center", behavior: "smooth" });
	window.setTimeout(() => {
		block?.querySelector<HTMLElement>(CONTROL_SELECTOR)?.focus({ preventScroll: true });
	}, SCROLL_SETTLE_MS);
}
