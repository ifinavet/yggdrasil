import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getFileProblem, MAX_ATTACHED_FILES } from "@workspace/shared/files";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { shrinkImage } from "@workspace/ui/lib/shrink-image";
import { uploadFile } from "@workspace/ui/lib/upload-file";
import { useAction, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { useState } from "react";
import { toast } from "sonner";
import type { AttachedFile } from "./pending-question";

type Attachment = { key: string } & (AttachedFile | { name: string; fileId?: undefined });

const TOO_MANY = `Du kan legge ved høyst ${MAX_ATTACHED_FILES} filer.`;
const UPLOAD_ERROR = "Kunne ikke laste opp filen. Prøv igjen.";

export function useAttachments() {
	const generateUploadUrl = useMutation(api.assistant.files.generateUploadUrl);
	const readFile = useAction(api.assistant.fileReader.add);
	const [attachments, setAttachments] = useState<Attachment[]>([]);

	const remove = (key: string) =>
		setAttachments((current) => current.filter((attachment) => attachment.key !== key));

	async function upload(key: string, original: File) {
		try {
			const file = await shrinkImage(original);
			const problem = getFileProblem(file.name, file.size);
			if (problem) throw new ConvexError(problem);
			const storageId = await uploadFile(file, () => generateUploadUrl());
			const saved = await readFile({ storageId: storageId as Id<"_storage">, name: file.name });
			setAttachments((current) =>
				current.map((attachment) => (attachment.key === key ? { key, ...saved } : attachment)),
			);
		} catch (error) {
			remove(key);
			toast.error(`${original.name}: ${getConvexErrorMessage(error, UPLOAD_ERROR)}`);
		}
	}

	function attach(...files: File[]) {
		const accepted = files.slice(0, MAX_ATTACHED_FILES - attachments.length);
		if (accepted.length < files.length) toast.error(TOO_MANY);
		const added = accepted.map((file) => ({ key: crypto.randomUUID(), file }));
		setAttachments((current) => [
			...current,
			...added.map(({ key, file }) => ({ key, name: file.name })),
		]);
		for (const { key, file } of added) void upload(key, file);
	}

	return {
		attachments,
		files: attachments.flatMap(({ fileId, name }) => (fileId ? [{ fileId, name }] : [])),
		isUploading: attachments.some(({ fileId }) => !fileId),
		attach,
		remove,
		clear: () => setAttachments([]),
	};
}
