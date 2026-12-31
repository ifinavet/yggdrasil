"use node";

import { GOOGLE_DRIVE_API_URL } from "@workspace/shared/constants";
import { ConvexError } from "convex/values";
import type { GoogleConfig } from "../iam/config";
import { createGoogleAuth } from "../iam/google";
import { getStatusCode } from "../iam/googleCalendar";

export const DRIVE_DOCUMENT = "application/vnd.google-apps.document";
export const DRIVE_FOLDER = "application/vnd.google-apps.folder";
export const SHARED_DRIVES = { supportsAllDrives: true };

const IMAGE = /!\[[^\]]*\]\[[^\]]*\]|^\[[^\]]+\]: <data:.*$/gm;

type DriveRequest = {
	method?: "GET" | "POST" | "PATCH";
	params?: object;
	data?: object;
	responseType?: "text" | "arraybuffer";
};

export type DriveCall = <T>(action: string, url: string, request?: DriveRequest) => Promise<T>;

export class DriveError extends ConvexError<string> {
	constructor(
		action: string,
		readonly status: number | undefined,
	) {
		super(
			status
				? `Google svarte ${status} da vi skulle ${action}.`
				: `Fikk ikke kontakt med Google da vi skulle ${action}.`,
		);
	}
}

export function quoteQueryValue(value: string) {
	const escaped = value.replaceAll(/[\\']/g, String.raw`\$&`);
	return `'${escaped}'`;
}

export function createDriveCall(config: GoogleConfig, scope: string): DriveCall {
	const auth = createGoogleAuth(config, null, scope);
	return async <T>(action: string, url: string, request: DriveRequest = {}) => {
		try {
			return (await auth.request<T>({ url, ...request })).data;
		} catch (error) {
			throw new DriveError(action, getStatusCode(error));
		}
	};
}

export async function listFiles<File>(
	call: DriveCall,
	action: string,
	conditions: readonly string[],
	fields: string,
) {
	const matchedFiles: File[] = [];
	let pageToken: string | undefined;
	do {
		const page = await call<{ files?: File[]; nextPageToken?: string }>(
			action,
			GOOGLE_DRIVE_API_URL,
			{
				params: {
					...SHARED_DRIVES,
					includeItemsFromAllDrives: true,
					q: [...conditions, "trashed = false"].join(" and "),
					fields: `nextPageToken,files(${fields})`,
					orderBy: "name",
					pageSize: 1000,
					...(pageToken && { pageToken }),
				},
			},
		);
		matchedFiles.push(...(page.files ?? []));
		pageToken = page.nextPageToken;
	} while (pageToken);
	return matchedFiles;
}

export async function downloadMarkdown(call: DriveCall, action: string, docId: string) {
	const markdown = await call<string>(action, `${GOOGLE_DRIVE_API_URL}/${docId}/export`, {
		params: { mimeType: "text/markdown" },
		responseType: "text",
	});
	return markdown.replaceAll(IMAGE, "").trim();
}
