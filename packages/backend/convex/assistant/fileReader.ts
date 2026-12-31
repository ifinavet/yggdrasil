"use node";

import { FILE_TYPES, getFileProblem, getFileType, isImage } from "@workspace/shared/files";
import { ConvexError, type ObjectType, v } from "convex/values";
import { internal } from "../_generated/api";
import { type ActionCtx, action } from "../functions";
import { removeSecrets } from "../lib/redaction";
import { VECTOR_IMAGE } from "./files";
import { readPdfText, readWordText } from "./fileText";
import { attachedFile } from "./schema";
import { readAllSpreadsheetText, readCsvText } from "./spreadsheets";

const MAX_TEXT_LENGTH = 60_000;
const CUT_NOTICE = "\n\n(Resten av filen er kuttet, fordi den er for lang.)";
const UNREADABLE = "Klarte ikke å lese filen. Sjekk at den ikke er skadet eller har passord.";
const NO_TEXT = "Fant ingen tekst i filen. Er den skannet, kan du legge ved bilder av sidene.";

async function readText(contentType: string, file: ArrayBuffer) {
	switch (contentType) {
		case FILE_TYPES.pdf:
			return await readPdfText(file);
		case FILE_TYPES.word:
			return await readWordText(file);
		case FILE_TYPES.excel:
			return await readAllSpreadsheetText(file);
		case FILE_TYPES.csv:
			return readCsvText(new TextDecoder().decode(file));
		default:
			return new TextDecoder().decode(file);
	}
}

async function readSafeText(contentType: string, file: ArrayBuffer) {
	const content = await readText(contentType, file).catch((error: unknown) => {
		console.warn("Could not read a file for the assistant", error);
		throw new ConvexError(UNREADABLE);
	});
	const text = removeSecrets(content).trim();
	if (!text) throw new ConvexError(NO_TEXT);
	return text.length > MAX_TEXT_LENGTH ? text.slice(0, MAX_TEXT_LENGTH) + CUT_NOTICE : text;
}

const IMAGE_SIGNATURES = [
	["image/png", /^\u2030PNG/],
	["image/jpeg", /^\u00FF\u00D8\u00FF/],
	["image/webp", /^RIFF.{4}WEBP/s],
] as const;

// The model refuses an image with another type than its content, and the name can be wrong.
function readImageType(file: ArrayBuffer) {
	const start = new TextDecoder("windows-1252").decode(file.slice(0, 12));
	const type = IMAGE_SIGNATURES.find(([, signature]) => signature.test(start))?.[0];
	if (!type) throw new ConvexError("Klarte ikke å lese bildet. Lagre det som PNG eller JPG.");
	return type;
}

async function readContent(contentType: string, file: ArrayBuffer) {
	if (!isImage(contentType)) return { contentType, text: await readSafeText(contentType, file) };
	const type = contentType === VECTOR_IMAGE ? contentType : readImageType(file);
	return { contentType: type, image: new Blob([file], { type }) };
}

async function saveFile(ctx: ActionCtx, name: string, blob: Blob) {
	const problem = getFileProblem(name, blob.size);
	if (problem) throw new ConvexError(problem);
	const contentType = getFileType(name) ?? blob.type;
	const { image, ...content } = await readContent(contentType, await blob.arrayBuffer());
	const storageId = image && (await ctx.storage.store(image));
	try {
		return await ctx.runMutation(internal.assistant.files.save, { name, ...content, storageId });
	} catch (error) {
		if (storageId) await ctx.storage.delete(storageId);
		throw error;
	}
}

export const add = action({
	args: { storageId: v.id("_storage"), name: v.string() },
	returns: v.object(attachedFile),
	handler: async (ctx, { storageId, name }): Promise<ObjectType<typeof attachedFile>> => {
		await ctx.runQuery(internal.assistant.files.requireUpload, { storageId });
		const blob = await ctx.storage.get(storageId);
		if (!blob) throw new ConvexError("Last opp filen på nytt.");
		try {
			return await saveFile(ctx, name, blob);
		} finally {
			await ctx.storage.delete(storageId);
		}
	},
});
