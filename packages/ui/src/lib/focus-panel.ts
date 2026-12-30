export function focusPanel(event: Event) {
	event.preventDefault();
	(event.currentTarget as HTMLElement).focus();
}
