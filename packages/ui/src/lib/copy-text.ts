import { toast } from "sonner";

export function copyText(text: string, success: string, failure = "Kunne ikke kopiere") {
	navigator.clipboard.writeText(text).then(
		() => toast.success(success),
		() => toast.error(failure),
	);
}
