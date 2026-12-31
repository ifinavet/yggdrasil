import { formatOsloToday } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { toast } from "sonner";

type SaveFeedback = {
	title: string;
	description: string;
	onSuccess: () => void;
	onError?: (error: unknown) => void;
};

export function showSaveError(error: unknown) {
	console.error("Noe gikk galt!", error);
	toast.error("Noe gikk galt!", { description: getConvexErrorMessage(error) });
}

export async function notifySave(
	save: Promise<unknown>,
	{ title, description, onSuccess, onError }: SaveFeedback,
) {
	try {
		await save;
		toast.success(title, { description: `${description}, ${formatOsloToday()}` });
		onSuccess();
	} catch (error) {
		showSaveError(error);
		onError?.(error);
	}
}
