"use node";

import { GOOGLE_DRIVE_API_URL, GOOGLE_DRIVE_READ_SCOPE } from "@workspace/shared/constants";
import { type ObjectType, v } from "convex/values";
import mammoth from "mammoth";
import { extractText } from "unpdf";
import { internal } from "../_generated/api";
import { type ActionCtx, internalAction } from "../functions";
import { type GoogleConfig, isDirectoryDisabled, readGoogleConfig } from "../iam/config";
import {
	createDriveCall,
	DRIVE_FOLDER,
	type DriveCall,
	DriveError,
	downloadMarkdown,
	listFiles,
	quoteQueryValue,
	SHARED_DRIVES,
} from "../lib/googleDrive";
import type { fileFields } from "./schema";
import {
	getNewestFiles,
	isInScope,
	READABLE_TYPES,
	ROOTS,
	type Root,
	removeSecrets,
	SPREADSHEET_TYPES,
	shouldOpenFolder,
} from "./scope";
import { readSpreadsheetText } from "./spreadsheets";

const FILE_FIELDS = "id,name,mimeType,modifiedTime,webViewLink,size";
const MAX_PARALLEL_FILES = 5;
const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024;
const GOOGLE_FILE = "application/vnd.google-apps.";

type DriveFile = {
	id: string;
	name: string;
	mimeType: string;
	modifiedTime: string;
	webViewLink?: string;
	size?: string;
};
type LibraryFile = ObjectType<typeof fileFields>;

function toLibraryFile(root: Root, file: DriveFile, path: string): LibraryFile {
	return {
		driveId: file.id,
		area: root.area,
		title: file.name,
		path,
		url: file.webViewLink ?? `https://drive.google.com/open?id=${file.id}`,
		mimeType: file.mimeType,
		modifiedAt: Date.parse(file.modifiedTime),
	};
}

function isTooLarge({ name, mimeType, size }: DriveFile) {
	const tooLarge = !mimeType.startsWith(GOOGLE_FILE) && Number(size) > MAX_DOWNLOAD_BYTES;
	if (tooLarge) console.warn(`${removeSecrets(name)} is too large for the assistant`);
	return tooLarge;
}

const isSyncable = (root: Root, file: DriveFile) => isInScope(root, file) && !isTooLarge(file);

async function listFolder(call: DriveCall, root: Root, folderId: string, path: string) {
	const children = await listFiles<DriveFile>(
		call,
		"lese mapper til assistenten",
		[`${quoteQueryValue(folderId)} in parents`],
		FILE_FIELDS,
	);
	const files: LibraryFile[] = [];
	for (const child of children) {
		if (child.mimeType === DRIVE_FOLDER) {
			if (shouldOpenFolder(child))
				files.push(...(await listFolder(call, root, child.id, `${path}/${child.name}`)));
		} else if (isSyncable(root, child)) files.push(toLibraryFile(root, child, path));
	}
	return files;
}

async function getSingleFile(call: DriveCall, root: Root) {
	const file = await call<DriveFile>(
		"finne en fil til assistenten",
		`${GOOGLE_DRIVE_API_URL}/${root.id}`,
		{ params: { ...SHARED_DRIVES, fields: FILE_FIELDS } },
	);
	return isSyncable(root, file) ? [toLibraryFile(root, file, "")] : [];
}

const isNotShared = (error: unknown) => error instanceof DriveError && error.status === 404;

async function listSharedFiles(call: DriveCall, root: Root) {
	try {
		return root.isFile
			? await getSingleFile(call, root)
			: await listFolder(call, root, root.id, root.name);
	} catch (error) {
		if (!isNotShared(error)) throw error;
		console.warn(`${root.name} is not shared with the assistant`);
		return [];
	}
}

async function readText(call: DriveCall, { driveId, mimeType, title }: LibraryFile) {
	const action = "lese et dokument til assistenten";
	const url = `${GOOGLE_DRIVE_API_URL}/${driveId}`;
	const download = () =>
		call<ArrayBuffer>(action, url, {
			params: { ...SHARED_DRIVES, alt: "media" },
			responseType: "arraybuffer",
		});
	switch (mimeType) {
		case READABLE_TYPES.document:
			return await downloadMarkdown(call, action, driveId);
		case READABLE_TYPES.slides:
			return await call<string>(action, `${url}/export`, {
				params: { mimeType: "text/plain" },
				responseType: "text",
			});
		case READABLE_TYPES.word:
			return (await mammoth.extractRawText({ buffer: Buffer.from(await download()) })).value;
		case READABLE_TYPES.pdf:
			return (await extractText(new Uint8Array(await download()), { mergePages: true })).text;
		case SPREADSHEET_TYPES.excel:
			return await readSpreadsheetText(title, await download());
		case SPREADSHEET_TYPES.sheets:
			return await readSpreadsheetText(
				title,
				await call<ArrayBuffer>(action, `${url}/export`, {
					params: { mimeType: SPREADSHEET_TYPES.excel },
					responseType: "arraybuffer",
				}),
			);
		default:
			throw new Error(`Kan ikke lese ${mimeType}.`);
	}
}

async function syncDrive(ctx: ActionCtx, config: GoogleConfig) {
	const call = createDriveCall(config, GOOGLE_DRIVE_READ_SCOPE);
	const listedAt = Date.now();
	const sharedFiles = await Promise.all(ROOTS.map((root) => listSharedFiles(call, root)));
	const unread = await ctx.runMutation(internal.assistant.documents.reconcile, {
		listedAt,
		files: getNewestFiles(sharedFiles.flat()).map((file) => ({
			...file,
			title: removeSecrets(file.title),
			path: removeSecrets(file.path),
		})),
	});
	const readNext = async () => {
		for (let next = unread.pop(); next; next = unread.pop()) {
			const { id, file } = next;
			try {
				const text = removeSecrets(await readText(call, file)).trim();
				await ctx.runMutation(internal.assistant.documents.saveText, { id, file, text });
			} catch (error) {
				console.error(`Could not read ${file.title}`, error);
			}
		}
	};
	await Promise.all(Array.from({ length: MAX_PARALLEL_FILES }, readNext));
}

export const start = internalAction({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const config = isDirectoryDisabled() ? null : readGoogleConfig();
		if (config) await syncDrive(ctx, config);
		return null;
	},
});
