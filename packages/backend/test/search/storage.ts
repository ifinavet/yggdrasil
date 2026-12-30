import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { internal } from "../../convex/_generated/api";
import type { Area } from "../../convex/assistant/scope";
import { buildCorpus, convertToHtml } from "./corpus";
import type { Document } from "./types";

const PARALLEL_WRITES = 10;

const { reconcile, saveText } = internal.assistant.documents;

type FileStore = Readonly<{
	reconcile: (
		args: FunctionArgs<typeof reconcile>,
	) => Promise<FunctionReturnType<typeof reconcile>>;
	saveText: (args: FunctionArgs<typeof saveText>) => Promise<unknown>;
}>;

type DriveDocument = Document & { collection: Area };

const isDriveDocument = (document: Document): document is DriveDocument =>
	document.collection !== "resources";

const buildFile = ({ id, collection, title, path, modifiedAt }: DriveDocument) => ({
	driveId: id,
	area: collection,
	title,
	path,
	url: `https://docs.google.com/document/d/${id}/edit`,
	mimeType: "application/vnd.google-apps.document",
	modifiedAt,
});

export async function storeDocuments(store: FileStore) {
	const documents = buildCorpus().filter(isDriveDocument);
	const textById = new Map(documents.map(({ id, text }) => [id, text]));
	const unread = await store.reconcile({
		files: documents.map(buildFile),
		listedAt: Date.now(),
	});
	for (let start = 0; start < unread.length; start += PARALLEL_WRITES)
		await Promise.all(
			unread
				.slice(start, start + PARALLEL_WRITES)
				.map(({ id, file }) =>
					store.saveText({ id, file, text: textById.get(file.driveId) ?? "" }),
				),
		);
	return unread.length;
}

export const buildResources = () =>
	buildCorpus()
		.filter(({ collection }) => collection === "resources")
		.map(({ title, text, modifiedAt }) => ({
			title,
			content: convertToHtml(text),
			excerpt: "",
			published: true,
			updatedAt: modifiedAt,
		}));
