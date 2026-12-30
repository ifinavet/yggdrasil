import { BOARD_MEETINGS_FOLDER_ID } from "@workspace/shared/constants";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DAY_IN_MS, setup, type TestBackend } from "../../test/fixtures";
import { configureGoogle } from "../../test/iamFakes";
import { internal } from "../_generated/api";
import { DRIVE_FOLDER } from "../lib/googleDrive";
import { READABLE_TYPES, SPREADSHEET_TYPES } from "./scope";

const { library, sync } = internal.assistant;
const GROUPS = "14BbTGAbpsK1sTkUphRwWBgktzvOD05Cj";

type DriveFile = {
	id: string;
	name: string;
	parents: string[];
	mimeType: string;
	modifiedTime: string;
	size?: string;
	content?: string | Uint8Array;
};

function buildDriveFile(
	id: string,
	name: string,
	parent: string,
	overrides: Partial<DriveFile> = {},
) {
	return {
		id,
		name,
		parents: [parent],
		mimeType: READABLE_TYPES.document,
		modifiedTime: "2026-11-24T10:00:00.000Z",
		content: `Teksten i ${name}`,
		...overrides,
	};
}

const buildWordFile = (text: string) =>
	zipSync({
		"[Content_Types].xml": strToU8(
			'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
		),
		"_rels/.rels": strToU8(
			'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
		),
		"word/document.xml": strToU8(
			`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
		),
	});

type Cell = string | number | boolean | Date | null;

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);

function buildCellXml(cell: Cell) {
	if (cell === null) return "";
	if (typeof cell === "string") return `<c t="inlineStr"><is><t>${cell}</t></is></c>`;
	if (typeof cell === "boolean") return `<c t="b"><v>${Number(cell)}</v></c>`;
	if (typeof cell === "number") return `<c><v>${cell}</v></c>`;
	return `<c s="1"><v>${(cell.getTime() - EXCEL_EPOCH) / DAY_IN_MS}</v></c>`;
}

function buildSpreadsheet(sheets: Record<string, Cell[][]>) {
	const names = Object.keys(sheets);
	const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
	const links = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
	const buildAddressAttribute = (row: number, column: number) =>
		` r="${String.fromCharCode(65 + column)}${row + 1}"`;
	const buildSheetXml = (rows: Cell[][]) =>
		`<worksheet xmlns="${main}"><sheetData>${rows
			.map(
				(row, index) =>
					`<row r="${index + 1}">${row
						.map((cell, column) =>
							buildCellXml(cell).replace("<c", `<c${buildAddressAttribute(index, column)}`),
						)
						.join("")}</row>`,
			)
			.join("")}</sheetData></worksheet>`;
	return zipSync({
		"xl/workbook.xml": strToU8(
			`<workbook xmlns="${main}" xmlns:r="${links}"><sheets>${names
				.map((name, index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="r${index + 1}"/>`)
				.join("")}</sheets></workbook>`,
		),
		"xl/_rels/workbook.xml.rels": strToU8(
			`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names
				.map(
					(_, index) =>
						`<Relationship Id="r${index + 1}" Type="${links}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
				)
				.join(
					"",
				)}<Relationship Id="styles" Type="${links}/styles" Target="styles.xml"/></Relationships>`,
		),
		"xl/styles.xml": strToU8(
			`<styleSheet xmlns="${main}"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/></cellXfs></styleSheet>`,
		),
		...Object.fromEntries(
			Object.values(sheets).map((rows, index) => [
				`xl/worksheets/sheet${index + 1}.xml`,
				strToU8(buildSheetXml(rows)),
			]),
		),
	});
}

function fakeDrive(files: DriveFile[], shared = [BOARD_MEETINGS_FOLDER_ID]) {
	const state = { files, shared, listStatus: 200, pageSize: 100, reads: [] as string[] };
	const createNotFoundResponse = () =>
		Response.json({ error: { message: "nei" } }, { status: 404 });

	function list(url: URL) {
		const query = url.searchParams.get("q") ?? "";
		const parents = [...query.matchAll(/'([^']+)' in parents/g)].map(([, id]) => id as string);
		if (state.listStatus !== 200)
			return Response.json({ error: { message: "nei" } }, { status: state.listStatus });
		const isKnownId = (id: string) =>
			state.shared.includes(id) || state.files.some((f) => f.id === id);
		if (!parents.every(isKnownId)) return createNotFoundResponse();
		const matches = state.files.filter((file) => parents.includes(file.parents[0] as string));
		const from = Number(url.searchParams.get("pageToken") ?? 0);
		const next = from + state.pageSize;
		return Response.json({
			files: matches.slice(from, next).map(({ content, ...file }) => file),
			...(next < matches.length && { nextPageToken: String(next) }),
		});
	}

	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: string | URL) => {
			const url = new URL(String(input));
			if (url.pathname.endsWith("/token"))
				return Response.json({ access_token: "token", expires_in: 3600 });
			if (url.pathname === "/drive/v3/files") return list(url);
			const [, id, exported] = /files\/([^/]+)(\/export)?$/.exec(url.pathname) ?? [];
			const file = state.files.find((candidate) => candidate.id === id);
			if (!file) return createNotFoundResponse();
			state.reads.push(file.id);
			const type = exported ? "text/plain" : "application/octet-stream";
			return new Response(file.content as BodyInit, { headers: { "Content-Type": type } });
		}),
	);
	return state;
}

const runSync = async (t: TestBackend) => {
	await t.action(sync.start, {});
};

const listDocumentTitles = async (t: TestBackend, area: "boardMeetings" | "groups") =>
	(await t.query(library.list, { area })).map(({ title }) => title);

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	await configureGoogle();
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("reading Drive", () => {
	it("reads files in subfolders, page by page, and leaves out what is not in scope", async () => {
		const state = fakeDrive([
			buildDriveFile("2026", "2026", BOARD_MEETINGS_FOLDER_ID, { mimeType: DRIVE_FOLDER }),
			buildDriveFile("a", "24.11", "2026"),
			buildDriveFile("b", "10.11", "2026", { modifiedTime: "2026-11-10T10:00:00.000Z" }),
			buildDriveFile("c", "Trivselssamtaler H26", "2026"),
			buildDriveFile("d", "Budsjett", "2026", {
				mimeType: "application/vnd.google-apps.spreadsheet",
			}),
			buildDriveFile("archive", "Arkiv", BOARD_MEETINGS_FOLDER_ID, { mimeType: DRIVE_FOLDER }),
			buildDriveFile("e", "Gammelt", "archive"),
		]);
		state.pageSize = 1;
		const { t } = await setup();
		await runSync(t);
		expect(await listDocumentTitles(t, "boardMeetings")).toEqual(["24.11", "10.11"]);
		expect(state.reads.sort()).toEqual(["a", "b"]);
	});

	it("reads Word files and removes secrets", async () => {
		fakeDrive([
			buildDriveFile("w", "18_1.docx", BOARD_MEETINGS_FOLDER_ID, {
				mimeType: READABLE_TYPES.word,
				content: buildWordFile("Vedtak: ny kaffetrakter. Konto 1234 56 78903."),
			}),
		]);
		const { t } = await setup();
		await runSync(t);
		const [found] = await t.query(library.search, { queries: ["kaffetrakter"] });
		expect(found?.text).toContain("Vedtak: ny kaffetrakter. Konto [fjernet].");
	});

	it.each(Object.values(SPREADSHEET_TYPES))(
		"reads every sheet of accounts as %s",
		async (mimeType) => {
			fakeDrive([
				buildDriveFile("r", "Regnskap 26", BOARD_MEETINGS_FOLDER_ID, {
					mimeType,
					content: buildSpreadsheet({
						Budsjett: [
							["Bedpres", 240_000],
							["Styremat", 203.7333],
						],
						Tom: [],
						Status: [[null, "Overskudd", 442_040]],
					}),
				}),
			]);
			const { t } = await setup();
			await runSync(t);
			const [found] = await t.query(library.search, { queries: ["overskudd"] });
			expect(found?.text).toContain(
				"## Budsjett\nBedpres | 240000\nStyremat | 203.73\n\n## Status\n | Overskudd | 442040",
			);
			expect(found?.text).not.toContain("Tom");
		},
	);

	it("reads who is responsible in plans, but not unknown columns or sheets", async () => {
		fakeDrive([
			buildDriveFile("s", "Semesterplan H26", BOARD_MEETINGS_FOLDER_ID, {
				mimeType: SPREADSHEET_TYPES.sheets,
				content: buildSpreadsheet({
					Plan: [
						[null, null, "Bedriftskontakt", null, "Studentkontakt"],
						[
							"Dato",
							"Bedrift",
							"Kontaktperson",
							"Epost",
							"Ansvarlig",
							"Mat bestilt",
							"Stand",
							"Deltakere",
						],
						[null, null, null, null, "Navn", "x"],
						[
							new Date("2026-08-04"),
							"Eksempelfirma",
							"Kari Kontakt",
							"kari@firma.no",
							"Ola",
							true,
							null,
							"Student Studentsen",
						],
						["11. august", "Prøvefirma", null, null, "Ida", false, "Konto 1234 56 78903"],
					],
					Deltakere: [
						["Dato", "Epost", "Mat"],
						["1. mai", "student@uio.no", "Vegetar"],
					],
					Navneliste: [
						["Navn", "Epost", "Mat"],
						["Student Studentsen", "student@uio.no", "Vegetar"],
					],
				}),
			}),
		]);
		const { t } = await setup();
		await runSync(t);
		const [found] = await t.query(library.search, { queries: ["eksempelfirma"] });
		expect(found?.text?.split("\n\n").slice(1).join("\n\n")).toBe(
			"## Plan\nDato | Bedrift | Kontaktperson | Epost | Ansvarlig | Mat bestilt | Stand\n04.08.2026 | Eksempelfirma | Kari Kontakt | kari@firma.no | Ola | ja\n11. august | Prøvefirma |  |  | Ida | nei | Konto [fjernet]",
		);
	});

	it("counts the answers from companies", async () => {
		fakeDrive([
			buildDriveFile("b", "Bedriftsoversikt_V27", BOARD_MEETINGS_FOLDER_ID, {
				mimeType: SPREADSHEET_TYPES.sheets,
				content: buildSpreadsheet({
					Tracker: [
						["-", "Bedrift", "Svar"],
						["Ola", "Alfa", "JA"],
						["Ola", "Beta", "NEI"],
						["Ida", "Gamma", "JA"],
						["Ida", "Delta", null],
					],
				}),
			}),
		]);
		const { t } = await setup();
		await runSync(t);
		const [found] = await t.query(library.search, { queries: ["delta"] });
		expect(found?.text).toContain(
			"Svar, antall: JA: 2, NEI: 1, tomt: 1\nAnsvarlig | Bedrift | Svar\nOla | Alfa | JA",
		);
	});

	it("skips large files, but not Google documents, which are exported as text", async () => {
		const limit = 20 * 1024 * 1024;
		const large = { mimeType: READABLE_TYPES.word, size: String(limit + 1) };
		const state = fakeDrive([
			buildDriveFile("large", "Stor.docx", BOARD_MEETINGS_FOLDER_ID, large),
			buildDriveFile("allowed", "Akkurat.docx", BOARD_MEETINGS_FOLDER_ID, {
				mimeType: READABLE_TYPES.word,
				size: String(limit),
				content: buildWordFile("Innenfor grensen"),
			}),
			buildDriveFile("doc", "24.11", BOARD_MEETINGS_FOLDER_ID, { size: String(limit + 1) }),
		]);
		const { t } = await setup();
		await runSync(t);
		expect(state.reads.sort()).toEqual(["allowed", "doc"]);
		expect((await listDocumentTitles(t, "boardMeetings")).sort()).toEqual([
			"24.11",
			"Akkurat.docx",
		]);
		expect(console.warn).toHaveBeenCalledWith("Stor.docx is too large for the assistant");
	});

	it("does not remove a document that a newer run has added", async () => {
		fakeDrive([buildDriveFile("a", "24.11", BOARD_MEETINGS_FOLDER_ID)]);
		const { t } = await setup();
		await runSync(t);
		const { reconcile } = internal.assistant.documents;
		await t.mutation(reconcile, { files: [], listedAt: 0 });
		expect(await t.query(library.search, { queries: ["teksten"] })).toHaveLength(1);
	});

	it("does not replace a newer text with an older one", async () => {
		fakeDrive([buildDriveFile("a", "24.11", BOARD_MEETINGS_FOLDER_ID)]);
		const { t } = await setup();
		await runSync(t);
		const {
			_id: id,
			area,
			title,
			path,
			url,
			mimeType,
			modifiedAt,
			driveId,
		} = await t.run(async (ctx) => {
			const row = await ctx.db.query("assistantDocuments").first();
			if (!row) throw new Error("Expected a document");
			return row;
		});
		const file = { area, title, path, url, mimeType, driveId, modifiedAt: modifiedAt - 1 };
		await t.mutation(internal.assistant.documents.saveText, { id, file, text: "Gammelt utkast" });
		expect(await t.query(library.search, { queries: ["utkast"] })).toEqual([]);
	});

	it("only reads a file again when it has changed", async () => {
		const state = fakeDrive([buildDriveFile("a", "24.11", BOARD_MEETINGS_FOLDER_ID)]);
		const { t } = await setup();
		await runSync(t);
		await runSync(t);
		expect(state.reads).toEqual(["a"]);
		Object.assign(state.files[0] as DriveFile, {
			modifiedTime: "2026-11-25T10:00:00.000Z",
			content: "Rettet referat",
		});
		await runSync(t);
		expect(state.reads).toEqual(["a", "a"]);
		expect(await t.query(library.search, { queries: ["rettet"] })).toHaveLength(1);
	});

	it("removes documents that are deleted or no longer shared", async () => {
		const state = fakeDrive(
			[
				buildDriveFile("a", "24.11", BOARD_MEETINGS_FOLDER_ID),
				buildDriveFile("b", "10.11", BOARD_MEETINGS_FOLDER_ID),
				buildDriveFile("g", "Ansvar", GROUPS),
			],
			[BOARD_MEETINGS_FOLDER_ID, GROUPS],
		);
		const { t } = await setup();
		await runSync(t);
		expect(await listDocumentTitles(t, "groups")).toEqual(["Ansvar"]);
		state.files.splice(1, 1);
		state.shared = [BOARD_MEETINGS_FOLDER_ID];
		vi.setSystemTime("2026-12-30T10:00:00Z");
		await runSync(t);
		expect(await listDocumentTitles(t, "boardMeetings")).toEqual(["24.11"]);
		expect(await listDocumentTitles(t, "groups")).toEqual([]);
		expect(await t.run((ctx) => ctx.db.query("assistantTexts").collect())).toHaveLength(1);
	});

	it.each([403, 500])("keeps every document when Google answers %i", async (status) => {
		const state = fakeDrive([buildDriveFile("a", "24.11", BOARD_MEETINGS_FOLDER_ID)]);
		const { t } = await setup();
		await runSync(t);
		state.listStatus = status;
		await expect(t.action(sync.start, {})).rejects.toThrow(`Google svarte ${status}`);
		expect(await listDocumentTitles(t, "boardMeetings")).toEqual(["24.11"]);
	});

	it("goes on when one file cannot be read, and tries it again the next time", async () => {
		const state = fakeDrive([
			buildDriveFile("bad", "Ødelagt.docx", BOARD_MEETINGS_FOLDER_ID, {
				mimeType: READABLE_TYPES.word,
				content: "ikke en Word-fil",
			}),
			buildDriveFile("a", "24.11", BOARD_MEETINGS_FOLDER_ID),
		]);
		const { t } = await setup();
		await runSync(t);
		expect(await listDocumentTitles(t, "boardMeetings")).toEqual(["24.11"]);
		await runSync(t);
		expect(state.reads.filter((id) => id === "bad")).toHaveLength(2);
	});

	it("keeps the old date when a changed file cannot be read", async () => {
		const state = fakeDrive([
			buildDriveFile("w", "Notat.docx", BOARD_MEETINGS_FOLDER_ID, {
				mimeType: READABLE_TYPES.word,
				content: buildWordFile("Gammelt vedtak"),
			}),
		]);
		const { t } = await setup();
		await runSync(t);
		const changed = { modifiedTime: "2026-12-01T10:00:00.000Z", content: "ødelagt" };
		Object.assign(state.files[0] as DriveFile, changed);
		await runSync(t);
		const [found] = await t.query(library.search, { queries: ["vedtak"] });
		expect(found?.detail).toContain("sist endret 24.11.2026");
		await runSync(t);
		expect(state.reads).toHaveLength(3);
	});

	it("removes secrets from titles", async () => {
		fakeDrive([buildDriveFile("a", "Rapport 12345678901", BOARD_MEETINGS_FOLDER_ID)]);
		const { t } = await setup();
		await runSync(t);
		expect(await listDocumentTitles(t, "boardMeetings")).toEqual(["Rapport [fjernet]"]);
	});

	it("keeps files apart when only the removed number in the name differs", async () => {
		fakeDrive([
			buildDriveFile("a", "Rapport 01020312345", BOARD_MEETINGS_FOLDER_ID),
			buildDriveFile("b", "Rapport 01020354321", BOARD_MEETINGS_FOLDER_ID),
		]);
		const { t } = await setup();
		await runSync(t);
		expect(await listDocumentTitles(t, "boardMeetings")).toEqual([
			"Rapport [fjernet]",
			"Rapport [fjernet]",
		]);
	});

	it("uses the meeting date from Bifrost, since titles lack the year", async () => {
		fakeDrive([
			buildDriveFile("old", "05.12", BOARD_MEETINGS_FOLDER_ID),
			buildDriveFile("new", "24.11", BOARD_MEETINGS_FOLDER_ID),
		]);
		const { t } = await setup();
		await t.run(async (ctx) => {
			await ctx.db.insert("boardMeetingArchive", { date: "2025-12-05", docId: "old" });
			await ctx.db.insert("boardMeetingArchive", { date: "2026-11-24", docId: "new" });
		});
		await runSync(t);
		expect(await listDocumentTitles(t, "boardMeetings")).toEqual(["24.11", "05.12"]);
		const [latest] = await t.query(library.list, { area: "boardMeetings" });
		expect(latest?.detail).toContain("møte 24.11.2026");
	});

	it("cuts very long documents and says so", async () => {
		fakeDrive([
			buildDriveFile("a", "Lang", BOARD_MEETINGS_FOLDER_ID, { content: "ord ".repeat(20_000) }),
		]);
		const { t } = await setup();
		await runSync(t);
		const [found] = await t.query(library.list, { area: "boardMeetings" });
		const read = await t.query(library.read, { key: found?.key ?? "" });
		expect(read?.text).toMatch(/Resten er ikke med her\.\]$/);
	});
});

describe("status", () => {
	it("does nothing without a Google connection", async () => {
		vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_EMAIL", "");
		const state = fakeDrive([buildDriveFile("a", "24.11", BOARD_MEETINGS_FOLDER_ID)]);
		const { t } = await setup();
		await runSync(t);
		expect(state.reads).toEqual([]);
	});
});
