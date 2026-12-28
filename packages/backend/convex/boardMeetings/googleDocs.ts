"use node";

import {
	BOARD_MEETINGS_FOLDER_ID,
	docUrl,
	GOOGLE_DOCS_API_URL,
	GOOGLE_DRIVE_API_URL,
	GOOGLE_DRIVE_SCOPE,
} from "@workspace/shared/constants";
import { ConvexError } from "convex/values";
import type { GoogleConfig } from "../iam/config";
import { googleAuth } from "../iam/google";
import { statusCode } from "../iam/googleCalendar";

const DOCUMENT = "application/vnd.google-apps.document";
const FOLDER = "application/vnd.google-apps.folder";
const IMAGE = /!\[[^\]]*\]\[[^\]]*\]|^\[[^\]]+\]: <data:.*$/gm;
const SHARED_DRIVES = { supportsAllDrives: true };

type File = { id: string; name: string; appProperties?: { filled?: string } };
type TextElement = { startIndex?: number; textRun?: { content?: string } };
type Document = { body?: { content?: { paragraph?: { elements?: TextElement[] } }[] } };
type Request = {
	method?: "GET" | "POST" | "PATCH";
	params?: object;
	data?: object;
	responseType?: "text";
};

export type Replacement = Readonly<{ find: string; replace: string }>;
export type Link = Readonly<{ text: string; docId: string }>;

function quoted(value: string) {
	const escaped = value.replaceAll(/[\\']/g, String.raw`\$&`);
	return `'${escaped}'`;
}

export function googleDocsClient(config: GoogleConfig) {
	const auth = googleAuth(config, null, GOOGLE_DRIVE_SCOPE);

	async function call<T>(action: string, url: string, request: Request = {}): Promise<T> {
		try {
			return (await auth.request<T>({ url, ...request })).data;
		} catch (error) {
			const status = statusCode(error);
			throw new ConvexError(
				status
					? `Google svarte ${status} da vi skulle ${action}.`
					: `Fikk ikke kontakt med Google da vi skulle ${action}.`,
			);
		}
	}

	async function findFiles(action: string, conditions: string[]) {
		const { files } = await call<{ files?: File[] }>(action, GOOGLE_DRIVE_API_URL, {
			params: {
				...SHARED_DRIVES,
				includeItemsFromAllDrives: true,
				q: [...conditions, "trashed = false"].join(" and "),
				fields: "files(id,name,appProperties)",
				orderBy: "name",
				pageSize: 100,
			},
		});
		return files ?? [];
	}

	async function ensureFolder(parent: string, name: string) {
		const action = `finne mappen ${name}`;
		const [folder] = await findFiles(action, [
			`${quoted(parent)} in parents`,
			`name = ${quoted(name)}`,
			`mimeType = ${quoted(FOLDER)}`,
		]);
		if (folder) return folder.id;
		const created = await call<File>(`opprette mappen ${name}`, GOOGLE_DRIVE_API_URL, {
			method: "POST",
			params: SHARED_DRIVES,
			data: { name, mimeType: FOLDER, parents: [parent] },
		});
		return created.id;
	}

	async function updateFile(docId: string, data: object) {
		await call("oppdatere dokumentet", `${GOOGLE_DRIVE_API_URL}/${docId}`, {
			method: "PATCH",
			params: SHARED_DRIVES,
			data,
		});
	}

	async function editDocument(docId: string, requests: object[]) {
		await call("fylle ut dokumentet", `${GOOGLE_DOCS_API_URL}/${docId}:batchUpdate`, {
			method: "POST",
			data: { requests },
		});
	}

	async function linkText(docId: string, link: Link) {
		const { body } = await call<Document>("lese dokumentet", `${GOOGLE_DOCS_API_URL}/${docId}`, {
			params: { fields: "body.content.paragraph.elements(startIndex,textRun.content)" },
		});
		const element = body?.content
			?.flatMap(({ paragraph }) => paragraph?.elements ?? [])
			.find(({ textRun }) => textRun?.content?.includes(link.text));
		if (!element) return;
		const startIndex =
			(element.startIndex ?? 0) + (element.textRun?.content ?? "").indexOf(link.text);
		await editDocument(docId, [
			{
				updateTextStyle: {
					range: { startIndex, endIndex: startIndex + link.text.length },
					textStyle: { link: { url: docUrl(link.docId) } },
					fields: "link",
				},
			},
		]);
	}

	async function replaceText(docId: string, replacements: readonly Replacement[]) {
		await editDocument(
			docId,
			replacements.map(({ find, replace }) => ({
				replaceAllText: { containsText: { text: find, matchCase: true }, replaceText: replace },
			})),
		);
	}

	return {
		async listTemplates() {
			const files = await findFiles("lese møtemappen", [
				`${quoted(BOARD_MEETINGS_FOLDER_ID)} in parents`,
				`mimeType = ${quoted(DOCUMENT)}`,
			]);
			return files.map(({ id, name }) => ({ id, name }));
		},

		async readMinutes(docId: string) {
			const markdown = await call<string>(
				"lese referatet",
				`${GOOGLE_DRIVE_API_URL}/${docId}/export`,
				{ params: { mimeType: "text/markdown" }, responseType: "text" },
			);
			return markdown.replaceAll(IMAGE, "").trim();
		},

		async createMinutes({
			meetingId,
			title,
			folders,
			templateId,
			replacements,
			link,
		}: Readonly<{
			meetingId: string;
			title: string;
			folders: readonly string[];
			templateId: string;
			replacements: readonly Replacement[];
			link?: Link;
		}>): Promise<string> {
			const parent = await folders.reduce(
				async (folder, name) => ensureFolder(await folder, name),
				Promise.resolve(BOARD_MEETINGS_FOLDER_ID),
			);
			const [existing] = await findFiles("lete etter dokumentet", [
				`${quoted(parent)} in parents`,
				`appProperties has { key = 'boardMeetingId' and value = ${quoted(meetingId)} }`,
			]);
			const file =
				existing ??
				(await call<File>("kopiere malen", `${GOOGLE_DRIVE_API_URL}/${templateId}/copy`, {
					method: "POST",
					params: SHARED_DRIVES,
					data: { name: title, parents: [parent], appProperties: { boardMeetingId: meetingId } },
				}));
			if (existing?.appProperties?.filled) return file.id;
			await replaceText(file.id, replacements);
			if (link) await linkText(file.id, link);
			await updateFile(file.id, { appProperties: { filled: "true" } });
			return file.id;
		},

		async updateMinutes(docId: string, title: string, replacements: readonly Replacement[]) {
			await updateFile(docId, { name: title });
			await replaceText(docId, replacements);
		},
	};
}
