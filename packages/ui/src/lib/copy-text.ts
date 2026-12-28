import { toast } from "sonner";

export function copyText(label: string, text: string) {
	navigator.clipboard.writeText(text).then(
		() => toast.success(`${label} er kopiert`),
		() => toast.error("Kunne ikke kopiere"),
	);
}
