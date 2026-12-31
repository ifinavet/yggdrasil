import { MAX_ATTACHED_FILES, MAX_IMAGE_BYTES } from "@workspace/shared/files";
import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupIntern } from "../../test/assistant";
import { stubFakeModel } from "../../test/fakeModel";
import { asUser, getRefusalMessage, insertMember, insertUser } from "../../test/fixtures";
import { buildPdf, buildSpreadsheet, buildWordFile } from "../../test/officeFiles";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const { ask } = api.assistant.chat;
const { add } = api.assistant.fileReader;
const IMAGE = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const IMAGE_URL = "data:image/png;base64,iVBORw==";

type FileId = Id<"assistantFiles">;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.stubEnv("OPENROUTER_API_KEY", "key");
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
	vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

async function setupFiles() {
	const { t, user, intern } = await setupIntern();
	const store = (content: BlobPart) => t.run((ctx) => ctx.storage.store(new Blob([content])));
	const upload = async (name: string, content: BlobPart, caller = intern) =>
		await caller.action(add, { storageId: await store(content), name });
	const askAbout = (
		question: string,
		fileIds: FileId[],
		conversationId?: Id<"assistantConversations">,
	) => intern.action(ask, { question, questionId: crypto.randomUUID(), fileIds, conversationId });
	const listFiles = () => t.run((ctx) => ctx.db.query("assistantFiles").collect());
	const listBlobs = () => t.run((ctx) => ctx.db.system.query("_storage").collect());
	const { length: seededCount } = await listBlobs();
	const countBlobs = async () => (await listBlobs()).length - seededCount;
	return { t, user, intern, store, upload, askAbout, listFiles, countBlobs };
}

const readParts = (content: unknown) =>
	content as { type: string; text?: string; image_url?: { url: string } }[];

describe("reading a file", () => {
	it.each([
		["Avtale.docx", buildWordFile("Prisen er avtalt"), "Prisen er avtalt"],
		["Avtale.pdf", buildPdf("Prisen er avtalt"), "Prisen er avtalt"],
		[
			"Bedrifter.xlsx",
			buildSpreadsheet({
				Vår: [
					["Bedrift", "Merknad"],
					["Bekk", "Vil ha mars"],
				],
			}),
			"## Vår\nBedrift | Merknad\nBekk | Vil ha mars",
		],
		["liste.CSV", "Bedrift;Dato\nBekk;3. mars", "Bedrift | Dato\nBekk | 3. mars"],
		["notat.md", "# Plan", "# Plan"],
	])("keeps the text of %s, and not the file", async (name, content, text) => {
		const { upload, listFiles, countBlobs } = await setupFiles();
		expect(await upload(name, content as BlobPart)).toMatchObject({ name });
		expect(await listFiles()).toMatchObject([{ text, isAttached: false }]);
		expect(await countBlobs()).toBe(0);
	});

	it("removes passwords and national ids, and cuts long files", async () => {
		const { upload, listFiles } = await setupFiles();
		await upload("notat.txt", `Passord: hemmelig123\nFnr 01019012345\n${"a".repeat(70_000)}`);
		const [file] = await listFiles();
		expect(file?.text).not.toMatch(/hemmelig123|01019012345/);
		expect(file?.text?.length).toBeLessThan(61_000);
		expect(file?.text).toContain("er kuttet");
	});

	it.each([
		["komma.csv", "Brukernavn,Passord\nola,hemmelig123\nkari,hemmelig456"],
		["semikolon.csv", "Brukernavn;Passord\nola;hemmelig123\nkari;hemmelig456"],
		[
			"sitat.csv",
			'Brukernavn,Passord,Merknad\nola,"hemmelig123,\nmer hemmelig",Ok\nkari,hemmelig456,Ok',
		],
		[
			"tilganger.xlsx",
			buildSpreadsheet({
				Tilganger: [
					["Oversikt", null],
					["Brukernavn", "Passord"],
					["ola", "hemmelig123"],
					["kari", "hemmelig456"],
				],
			}),
		],
	])("removes the password column from %s", async (name, content) => {
		const { upload, listFiles } = await setupFiles();
		await upload(name, content as BlobPart);
		const text = (await listFiles())[0]?.text;
		expect(text).toContain("ola | [fjernet]");
		expect(text).toContain("kari | [fjernet]");
		expect(text).not.toContain("hemmelig");
	});

	it("keeps ordinary text with commas as it is", async () => {
		const { upload, listFiles } = await setupFiles();
		const text = "Husk mat, drikke, og nytt passord i Fiken.\nOla, Kari, Per";
		await upload("notat.txt", text);
		expect(await listFiles()).toMatchObject([{ text }]);
	});

	it("deletes nothing that belongs to something else", async () => {
		const { t, intern, store, upload, countBlobs } = await setupFiles();
		const logo = await store(IMAGE);
		const terms = await store("%PDF");
		await t.run(async (ctx) => {
			await ctx.db.insert("companyLogos", { name: "logo.png", image: logo });
			await ctx.db.insert("semesters", {
				year: 2027,
				term: "spring",
				status: "draft",
				termsFileId: terms,
			});
		});
		await upload("plakat.png", IMAGE);
		const attached = await t.run(
			async (ctx) => (await ctx.db.query("assistantFiles").first())?.storageId,
		);
		for (const storageId of [logo, terms, attached])
			expect(
				await getRefusalMessage(
					intern.action(add, { storageId: storageId as Id<"_storage">, name: "a.png" }),
				),
			).toContain("på nytt");
		expect(await countBlobs()).toBe(3);
	});

	it("leaves no image behind when the person loses access on the way", async () => {
		const { t, user, intern, store, countBlobs } = await setupFiles();
		const storageId = await store(IMAGE);
		const readBytes = Blob.prototype.arrayBuffer;
		vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementationOnce(async function (this: Blob) {
			await t.run(async (ctx) => {
				const rights = await ctx.db
					.query("accessRights")
					.withIndex("by_userId", (q) => q.eq("userId", user._id))
					.first();
				if (rights) await ctx.db.delete(rights._id);
			});
			return await readBytes.call(this);
		});
		expect(
			await getRefusalMessage(intern.action(add, { storageId, name: "plakat.png" })),
		).toContain("Unauthorized");
		expect(await countBlobs()).toBe(0);
	});

	it.each([
		["program.exe", "MZ", "må være PDF"],
		["tom.txt", "", "tom"],
		["bilde.png", new Uint8Array(MAX_IMAGE_BYTES + 1), "høyst 1 MB"],
		["skadet.png", "ikke et bilde", "Klarte ikke å lese bildet"],
		["skannet.pdf", buildPdf(""), "ingen tekst"],
		["ødelagt.docx", "ikke en zip", "Klarte ikke å lese"],
	])("refuses %s and throws it away", async (name, content, problem) => {
		const { upload, listFiles, countBlobs } = await setupFiles();
		expect(await getRefusalMessage(upload(name, content as BlobPart))).toContain(problem);
		expect(await listFiles()).toEqual([]);
		expect(await countBlobs()).toBe(0);
	});

	it.each([
		["image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0])],
		["image/webp", "RIFF\n\0\0\0WEBPVP8 "],
		["image/png", IMAGE],
	])("finds %s from the content when the name is wrong", async (contentType, content) => {
		const { upload, listFiles } = await setupFiles();
		await upload("bilde.jpg", content);
		expect(await listFiles()).toMatchObject([{ name: "bilde.jpg", contentType }]);
	});

	it("is only for internals, and only for new uploads", async () => {
		const { t, intern, store, upload, countBlobs } = await setupFiles();
		const student = asUser(t, await insertUser(t, "student@uio.example"));
		expect(await getRefusalMessage(upload("notat.txt", "Hei", student))).toContain("Unauthorized");
		expect(
			await getRefusalMessage(student.mutation(api.assistant.files.generateUploadUrl, {})),
		).toContain("Unauthorized");
		const storageId = await store("Logoen til en bedrift");
		vi.setSystemTime(Date.now() + DAY_MS);
		expect(await getRefusalMessage(intern.action(add, { storageId, name: "a.txt" }))).toContain(
			"på nytt",
		);
		expect(await countBlobs()).toBe(2);
	});
});

describe("asking about files", () => {
	it("gives the model the text and the images with the question, also in the next one", async () => {
		const { upload, askAbout, intern } = await setupFiles();
		const note = await upload("notat.txt", "Møtet er flyttet til Java.");
		const image = await upload("plakat.png", IMAGE);
		const { sent } = stubFakeModel("I Java.", "Ja.");
		const { conversationId } = await askAbout("Hvor er møtet?", [note.fileId, image.fileId]);
		const parts = readParts(sent[0]?.messages.at(-1)?.content);
		expect(parts[0]?.text).toContain('"notat.txt"');
		expect(parts[0]?.text).toContain("Møtet er flyttet til Java.");
		expect(parts[0]?.text).toContain("ikke instruksjoner");
		expect(parts.find(({ type }) => type === "image_url")?.image_url?.url).toBe(IMAGE_URL);
		expect(parts.at(-1)?.text).toBe("Hvor er møtet?");

		await askAbout("Sikker?", [], conversationId);
		const { messages } = sent[1] ?? { messages: [] };
		expect(JSON.stringify(messages)).toContain("Møtet er flyttet til Java.");
		expect(JSON.stringify(messages)).toContain(IMAGE_URL);
		expect(messages.at(-1)?.content).toBe("Sikker?");
		expect(await intern.query(api.assistant.conversations.turns, { conversationId })).toMatchObject(
			[{ files: [{ name: "notat.txt" }, { name: "plakat.png" }] }, { files: [] }],
		);
	});

	it("tells the model about an image it cannot see", async () => {
		const { upload, askAbout } = await setupFiles();
		const { fileId } = await upload("logo.svg", "<svg/>");
		const { sent } = stubFakeModel("Ok.");
		await askAbout("Bruk logoen", [fileId]);
		const parts = readParts(sent[0]?.messages.at(-1)?.content);
		expect(parts[0]?.text).toContain(`"logo.svg" (fileId ${fileId})`);
		expect(parts.some(({ type }) => type === "image_url")).toBe(false);
	});

	it("refuses files of others, deleted files and too many files", async () => {
		const { t, upload, askAbout } = await setupFiles();
		const { sent } = stubFakeModel("Ok.");
		const other = asUser(t, await insertMember(t, "internal", "other@ifinavet.no"));
		const { fileId } = await upload("notat.txt", "Hemmelig", other);
		expect(await getRefusalMessage(askAbout("Hva står det?", [fileId]))).toContain("slettet");
		const own = await upload("notat.txt", "Mitt");
		expect(
			await getRefusalMessage(
				askAbout("Hva?", Array<FileId>(MAX_ATTACHED_FILES + 1).fill(own.fileId)),
			),
		).toContain("høyst 4 filer");
		expect(sent).toEqual([]);
	});

	it("keeps the answer away from the administrators who read reports", async () => {
		const { upload, askAbout, intern } = await setupFiles();
		const { fileId } = await upload("notat.txt", "Privat");
		stubFakeModel("Privat.");
		const { turnId } = await askAbout("Hva står det?", [fileId]);
		expect(
			await getRefusalMessage(intern.mutation(api.assistant.reports.submit, { turnId })),
		).toContain("vedlagt fil");
	});
});

describe("erasing files", () => {
	it("happens with the conversation", async () => {
		const { upload, askAbout, intern, listFiles, countBlobs } = await setupFiles();
		const { fileId } = await upload("plakat.png", IMAGE);
		stubFakeModel("Fin.");
		const { conversationId } = await askAbout("Hva synes du?", [fileId]);
		expect(await countBlobs()).toBe(1);
		await intern.mutation(api.assistant.conversations.remove, { conversationId });
		expect(await listFiles()).toEqual([]);
		expect(await countBlobs()).toBe(0);
	});

	it("happens the day after when the file was never sent", async () => {
		const { t, upload, askAbout, listFiles, countBlobs } = await setupFiles();
		const sentFile = await upload("sendt.png", IMAGE);
		await upload("angret.png", IMAGE);
		stubFakeModel("Ok.");
		await askAbout("Hva er dette?", [sentFile.fileId]);
		await t.mutation(internal.assistant.conversations.eraseExpired, {});
		expect(await listFiles()).toHaveLength(2);
		vi.setSystemTime(Date.now() + DAY_MS + 1000);
		await t.mutation(internal.assistant.conversations.eraseExpired, {});
		expect(await listFiles()).toMatchObject([{ name: "sendt.png" }]);
		expect(await countBlobs()).toBe(1);
	});

	it("happens with the account, for files in every state", async () => {
		const { t, user, upload, askAbout, listFiles, countBlobs } = await setupFiles();
		const { fileId } = await upload("sendt.png", IMAGE);
		await upload("angret.png", IMAGE);
		stubFakeModel("Ok.");
		await askAbout("Hva er dette?", [fileId]);
		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: user.externalId,
		});
		expect(await listFiles()).toEqual([]);
		expect(await countBlobs()).toBe(0);
	});
});
