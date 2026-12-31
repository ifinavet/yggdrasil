"use node";

import {
	BOARD_MEETINGS_FOLDER_ID,
	buildDocUrl,
	GOOGLE_DOCS_API_URL,
	GOOGLE_DRIVE_API_URL,
	GOOGLE_DRIVE_SCOPE,
} from "@workspace/shared/constants";
import type { GoogleConfig } from "../iam/config";
import {
	createDriveCall,
	DRIVE_DOCUMENT,
	DRIVE_FOLDER,
	downloadMarkdown,
	listFiles,
	quoteQueryValue,
	SHARED_DRIVES,
} from "../lib/googleDrive";

type File = { id: string; name: string; appProperties?: { filled?: string } };
type TextElement = { startIndex?: number; textRun?: { content?: string } };
type Document = { body?: { content?: { paragraph?: { elements?: TextElement[] } }[] } };

export type Replacement = Readonly<{ find: string; replace: string }>;
export type Link = Readonly<{ text: string; docId: string }>;

export function createGoogleDocsClient(config: GoogleConfig) {
	const callDrive = createDriveCall(config, GOOGLE_DRIVE_SCOPE);

	const findFiles = (actionLabel: string, conditions: string[]) =>
		listFiles<File>(callDrive, actionLabel, conditions, "id,name,appProperties");

	async function ensureFolder(parent: string, name: string) {
		const actionLabel = `finne mappen ${name}`;
		const [folder] = await findFiles(actionLabel, [
			`${quoteQueryValue(parent)} in parents`,
			`name = ${quoteQueryValue(name)}`,
			`mimeType = ${quoteQueryValue(DRIVE_FOLDER)}`,
		]);
		if (folder) return folder.id;
		const created = await callDrive<File>(`opprette mappen ${name}`, GOOGLE_DRIVE_API_URL, {
			method: "POST",
			params: SHARED_DRIVES,
			data: { name, mimeType: DRIVE_FOLDER, parents: [parent] },
		});
		return created.id;
	}

	async function updateFile(docId: string, data: object) {
		await callDrive("oppdatere dokumentet", `${GOOGLE_DRIVE_API_URL}/${docId}`, {
			method: "PATCH",
			params: SHARED_DRIVES,
			data,
		});
	}

	async function editDocument(docId: string, requests: object[]) {
		await callDrive("fylle ut dokumentet", `${GOOGLE_DOCS_API_URL}/${docId}:batchUpdate`, {
			method: "POST",
			data: { requests },
		});
	}

	async function insertTextLink(docId: string, link: Link) {
		const { body } = await callDrive<Document>(
			"lese dokumentet",
			`${GOOGLE_DOCS_API_URL}/${docId}`,
			{
				params: { fields: "body.content.paragraph.elements(startIndex,textRun.content)" },
			},
		);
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
					textStyle: { link: { url: buildDocUrl(link.docId) } },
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
				`${quoteQueryValue(BOARD_MEETINGS_FOLDER_ID)} in parents`,
				`mimeType = ${quoteQueryValue(DRIVE_DOCUMENT)}`,
			]);
			return files.map(({ id, name }) => ({ id, name }));
		},

		async readMinutes(docId: string) {
			return await downloadMarkdown(callDrive, "lese referatet", docId);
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
				`${quoteQueryValue(parent)} in parents`,
				`appProperties has { key = 'boardMeetingId' and value = ${quoteQueryValue(meetingId)} }`,
			]);
			const file =
				existing ??
				(await callDrive<File>("kopiere malen", `${GOOGLE_DRIVE_API_URL}/${templateId}/copy`, {
					method: "POST",
					params: SHARED_DRIVES,
					data: { name: title, parents: [parent], appProperties: { boardMeetingId: meetingId } },
				}));
			if (existing?.appProperties?.filled) return file.id;
			await replaceText(file.id, replacements);
			if (link) await insertTextLink(file.id, link);
			await updateFile(file.id, { appProperties: { filled: "true" } });
			return file.id;
		},

		async updateMinutes(docId: string, title: string, replacements: readonly Replacement[]) {
			await updateFile(docId, { name: title });
			await replaceText(docId, replacements);
		},
	};
}
