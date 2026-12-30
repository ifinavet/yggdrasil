import type { OrganizerArchive } from "@workspace/shared/events/archived-organizers";
import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertUser,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const PAST = Date.parse("2016-09-15T14:15:00Z");
const EVENT_KEY = "2016-09-15:Fjordkode";
const organizersApi = api.events.archive.organizers;

const LEAD = { key: "p1", name: "Kari Fjord Nordmann", emails: ["karino@uio.no"] };
const HELPER = { key: "p2", name: "Ola Strand", emails: ["olastr@uio.no"] };

const buildArchive = (overrides: Partial<OrganizerArchive> = {}): OrganizerArchive => ({
	people: [LEAD, HELPER],
	events: [
		{
			eventKey: EVENT_KEY,
			organizers: [
				{ personKey: "p1", role: "hovedansvarlig" },
				{ personKey: "p2", role: "medhjelper" },
			],
		},
	],
	...overrides,
});

const insertAccount = (
	t: TestBackend,
	fields: { workspaceEmail: string; uioEmail?: string; userId?: string },
) =>
	t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			stage: "active",
			google: "existing",
			updatedAt: NOW,
			...fields,
		} as never),
	);

async function setupOrganizers() {
	const { t, companyId } = await setup();
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "admin");
	const admin = asUser(t, user);
	const eventId = await insertEvent(t, companyId, {
		eventStart: PAST,
		importKey: EVENT_KEY,
		importedTurnout: { attended: 46 },
	});
	const lead = await insertUser(t, "karino@uio.no", { firstName: "Kari", lastName: "Nordmann" });
	const importOrganizers = (archive: unknown = buildArchive()) =>
		admin.action(organizersApi.importOrganizers, { archive });
	const loadOrganizers = async () =>
		(await admin.query(api.events.queries.getEvent, { identifier: eventId })).importedOrganizers;
	const loadEvent = () => t.run((ctx) => ctx.db.get(eventId));
	return { t, companyId, admin, eventId, lead, importOrganizers, loadOrganizers, loadEvent };
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

describe("organizer archive access", () => {
	it.each(["editor", "internal", null] as const)("refuses the role %s", async (role) => {
		const { t, loadEvent } = await setupOrganizers();
		const user = await insertUser(t, "other@example.test");
		if (role) await grantRole(t, user._id, role);
		const client = asUser(t, user);
		const event = await loadEvent();
		await expect(
			client.action(organizersApi.importOrganizers, { archive: buildArchive() }),
		).rejects.toThrow();
		await expect(client.mutation(organizersApi.removeOrganizers, {})).rejects.toThrow();
		await expect(client.query(organizersApi.countLinkedEvents, {})).rejects.toThrow();
		expect(await loadEvent()).toEqual(event);
	});

	it("refuses a visitor without a login", async () => {
		const { t } = await setupOrganizers();
		await expect(
			t.action(organizersApi.importOrganizers, { archive: buildArchive() }),
		).rejects.toThrow();
		await expect(t.mutation(organizersApi.removeOrganizers, {})).rejects.toThrow();
	});
});

describe("organizer import", () => {
	it("links people with a user and creates no users for the others", async () => {
		const { t, admin, lead, importOrganizers, loadOrganizers } = await setupOrganizers();
		const countUsers = () => t.run(async (ctx) => (await ctx.db.query("users").collect()).length);
		const users = await countUsers();
		expect(await importOrganizers()).toEqual({
			linked: 1,
			kept: 0,
			unlinked: 0,
			missing: [],
			members: 1,
			unknownMembers: 1,
			nameMatches: [],
			unsureMembers: [],
		});
		expect(await loadOrganizers()).toEqual([
			{ userId: lead._id, role: "hovedansvarlig", name: "Kari Nordmann" },
		]);
		expect(await countUsers()).toBe(users);
		expect(await admin.query(organizersApi.countLinkedEvents, {})).toBe(1);
		const [overview] = await admin.query(api.events.queries.getAll, {
			semester: "høst",
			year: 2016,
		});
		expect(overview?.leadName).toBe("Kari Nordmann");
	});

	it("changes nothing the second time", async () => {
		const { importOrganizers, loadEvent } = await setupOrganizers();
		await importOrganizers();
		const event = await loadEvent();
		expect(await importOrganizers()).toMatchObject({ linked: 0, kept: 1 });
		expect(await loadEvent()).toEqual(event);
	});

	it("keeps the leading role of a person listed twice", async () => {
		const { lead, importOrganizers, loadOrganizers } = await setupOrganizers();
		await importOrganizers(
			buildArchive({
				events: [
					{
						eventKey: EVENT_KEY,
						organizers: [
							{ personKey: "p1", role: "medhjelper" },
							{ personKey: "p1", role: "organsvarlig" },
							{ personKey: "p1", role: "hovedansvarlig" },
						],
					},
				],
			}),
		);
		expect(await loadOrganizers()).toMatchObject([{ userId: lead._id, role: "hovedansvarlig" }]);
	});

	it("handles more people and events than one batch", async () => {
		const { t, companyId, importOrganizers } = await setupOrganizers();
		const indexes = Array.from({ length: 35 }, (_, index) => index);
		for (const index of indexes)
			await insertEvent(t, companyId, {
				eventStart: PAST + index * DAY_MS,
				importKey: `event:${index}`,
				importedTurnout: {},
			});
		const names = indexes.map((index) => `Medlem Berg${index}`);
		const linkedIndexes = [0, 9, 10, 34];
		for (const index of linkedIndexes)
			await insertUser(t, `member${index}@uio.no`, {
				firstName: "Medlem",
				lastName: names[index]?.split(" ")[1],
			});
		const result = await importOrganizers({
			people: indexes.map((index) => ({
				key: `m${index}`,
				name: names[index],
				emails: [`member${index}@uio.no`],
			})),
			events: indexes.map((index) => ({
				eventKey: `event:${index}`,
				organizers: [{ personKey: `m${index}`, role: "medhjelper" }],
			})),
		});
		expect(result).toMatchObject({ linked: 4, unlinked: 31, members: 4, unknownMembers: 31 });
		const linkedEmails = await t.run(async (ctx) => {
			const events = await ctx.db.query("events").collect();
			return await Promise.all(
				events.flatMap(({ importKey, importedOrganizers = [] }) =>
					importedOrganizers.map(async ({ userId }) => [
						importKey,
						(await ctx.db.get(userId))?.email,
					]),
				),
			);
		});
		expect(linkedEmails).toEqual(
			linkedIndexes.map((index) => [`event:${index}`, `member${index}@uio.no`]),
		);
	});

	it("adds a person who has got a user since the last import", async () => {
		const { t, importOrganizers, loadOrganizers } = await setupOrganizers();
		await importOrganizers();
		await insertUser(t, "olastr@uio.no", { firstName: "Ola", lastName: "Strand" });
		expect(await importOrganizers()).toMatchObject({ linked: 1, kept: 0 });
		expect(await loadOrganizers()).toHaveLength(2);
	});

	it("clears an event when a corrected file links nobody", async () => {
		const { importOrganizers, loadEvent } = await setupOrganizers();
		await importOrganizers();
		const people = [{ ...LEAD, name: "Siv Vik", emails: [] }, HELPER];
		expect(await importOrganizers(buildArchive({ people }))).toMatchObject({ unlinked: 1 });
		expect((await loadEvent())?.importedOrganizers).toBeUndefined();
	});

	it("reads an address with spaces and capitals", async () => {
		const { importOrganizers } = await setupOrganizers();
		const people = [{ ...LEAD, emails: [" KariNo@uio.no "] }, HELPER];
		expect(await importOrganizers(buildArchive({ people }))).toMatchObject({
			members: 1,
			nameMatches: [],
		});
	});

	it("leaves out events registered in Bifrost and events with organizers", async () => {
		const { t, companyId, eventId, lead, importOrganizers, loadEvent } = await setupOrganizers();
		const ownEventId = await insertEvent(t, companyId, { importKey: "own" });
		await insertOrganizer(t, eventId, lead._id, "medhjelper");
		const [entry] = buildArchive().events;
		expect(
			await importOrganizers(
				buildArchive({
					events: [
						{ eventKey: EVENT_KEY, organizers: entry?.organizers ?? [] },
						{ eventKey: "own", organizers: entry?.organizers ?? [] },
						{ eventKey: "2016-01-01:Ukjent", organizers: entry?.organizers ?? [] },
					],
				}),
			),
		).toMatchObject({ linked: 0, kept: 1, missing: ["own", "2016-01-01:Ukjent"] });
		expect((await loadEvent())?.importedOrganizers).toBeUndefined();
		expect((await t.run((ctx) => ctx.db.get(ownEventId)))?.importedOrganizers).toBeUndefined();
	});

	it.each([
		{ name: "another file", archive: { rows: [] }, message: "Filen har ikke lister" },
		{
			name: "an event listed twice",
			archive: buildArchive({ events: buildArchive().events.flatMap((event) => [event, event]) }),
			message: "Samme arrangement",
		},
		{
			name: "an unknown person",
			archive: buildArchive({ people: [LEAD] }),
			message: "en person som ikke står i filen",
		},
		{
			name: "a person listed twice",
			archive: buildArchive({ people: [LEAD, LEAD, HELPER] }),
			message: "Samme person",
		},
	])("refuses $name", async ({ archive, message }) => {
		const { importOrganizers, loadEvent } = await setupOrganizers();
		await expect(importOrganizers(archive)).rejects.toThrow(message);
		expect((await loadEvent())?.importedOrganizers).toBeUndefined();
	});
});

describe("member matching", () => {
	const person = { key: "p3", name: "Nora Lie", emails: ["noralie@uio.no", "nora.lie@navet.test"] };
	const importPerson = async (prepare: (t: TestBackend) => Promise<unknown>) => {
		const { t, importOrganizers, loadOrganizers } = await setupOrganizers();
		await prepare(t);
		const result = await importOrganizers({
			people: [person],
			events: [{ eventKey: EVENT_KEY, organizers: [{ personKey: "p3", role: "hovedansvarlig" }] }],
		});
		return { result, organizers: await loadOrganizers() };
	};
	const insertNora = (t: TestBackend, email: string, lastName = "Lie", firstName = "Nora") =>
		insertUser(t, email, { firstName, lastName });

	it("prefers the user of the member account over a second user", async () => {
		let userId = "";
		const { organizers } = await importPerson(async (t) => {
			await insertNora(t, "noralie@uio.no");
			userId = (await insertNora(t, "nora.lie@navet.test"))._id;
			await insertAccount(t, {
				workspaceEmail: "nora.lie@navet.test",
				uioEmail: "noralie@uio.no",
				userId,
			});
		});
		expect(organizers).toMatchObject([{ userId }]);
	});

	it("finds a private address by the full name", async () => {
		const { result, organizers } = await importPerson((t) =>
			insertNora(t, "nora@example.test", "LIE "),
		);
		expect(result).toMatchObject({ linked: 1, nameMatches: ["Nora Lie"] });
		expect(organizers).toHaveLength(1);
	});

	it("follows the address when the last name has changed", async () => {
		const { result } = await importPerson((t) => insertNora(t, "noralie@uio.no", "Dahl"));
		expect(result).toMatchObject({ linked: 1, members: 1, nameMatches: [] });
	});

	it.each([
		{
			name: "two users with the addresses and no member account",
			emails: ["noralie@uio.no", "nora.lie@navet.test"],
		},
		{ name: "two users with the full name", emails: ["a@example.test", "b@example.test"] },
	])("leaves out $name", async ({ emails }) => {
		const { result, organizers } = await importPerson(async (t) => {
			for (const email of emails) await insertNora(t, email);
		});
		expect(result).toMatchObject({ linked: 0, unlinked: 1, unsureMembers: ["Nora Lie"] });
		expect(organizers).toEqual([]);
	});

	it("leaves out an address that belongs to somebody else", async () => {
		const { result } = await importPerson((t) => insertNora(t, "noralie@uio.no", "Hansen", "Per"));
		expect(result).toMatchObject({ linked: 0, unsureMembers: ["Nora Lie"] });
	});

	it("leaves out a namesake with another UiO address", async () => {
		const { result } = await importPerson((t) => insertNora(t, "noral@uio.no"));
		expect(result).toMatchObject({ linked: 0, unsureMembers: ["Nora Lie"] });
	});

	it("leaves out a member with another UiO address", async () => {
		const { result } = await importPerson(async (t) => {
			const { _id: userId } = await insertNora(t, "nora@navet.test");
			await insertAccount(t, {
				workspaceEmail: "nora@navet.test",
				uioEmail: "noral@uio.no",
				userId,
			});
		});
		expect(result).toMatchObject({ linked: 0, unsureMembers: ["Nora Lie"] });
	});

	it("finds a namesake with the whole name as first name", async () => {
		const { result } = await importPerson(async (t) => {
			await insertNora(t, "nora@example.test");
			await insertNora(t, "other@example.test", "", "Nora Lie");
		});
		expect(result).toMatchObject({ linked: 0, unsureMembers: ["Nora Lie"] });
	});

	it("leaves out a name the file has twice", async () => {
		const { t, importOrganizers } = await setupOrganizers();
		await insertNora(t, "nora.lie@example.test");
		const namesake = { ...person, key: "p4", emails: ["noral@uio.no"] };
		await insertUser(t, "noral@uio.no", { firstName: "Per", lastName: "Dahl" });
		const result = await importOrganizers({ people: [person, namesake], events: [] });
		expect(result).toMatchObject({ members: 0, unsureMembers: ["Nora Lie", "Nora Lie"] });
	});

	it("never links two people to one user", async () => {
		const { t, importOrganizers } = await setupOrganizers();
		await insertNora(t, "nora@example.test");
		const namesake = { ...person, key: "p4", emails: ["nora@example.test"] };
		const result = await importOrganizers({ people: [person, namesake], events: [] });
		expect(result).toMatchObject({ members: 1, unsureMembers: ["Nora Lie"], nameMatches: [] });
	});

	it("leaves out a last name with too many users to compare", async () => {
		const { result } = await importPerson(async (t) => {
			for (let index = 0; index < 100; index++)
				await insertNora(t, `lie${index}@example.test`, "Lie", index === 0 ? "Nora" : "Siv");
		});
		expect(result).toMatchObject({ linked: 0, unsureMembers: ["Nora Lie"] });
	});

	it.each([
		{ name: "the first name", firstName: "Nora", lastName: "Vik", deleted: undefined },
		{ name: "the last name", firstName: "Siv", lastName: "Lie", deleted: undefined },
		{ name: "the name of a deleted user", firstName: "Nora", lastName: "Lie", deleted: true },
	])("never links on only $name", async ({ firstName, lastName, deleted }) => {
		const { result } = await importPerson((t) =>
			insertUser(t, "someone@example.test", { firstName, lastName, deleted }),
		);
		expect(result).toMatchObject({ linked: 0, unknownMembers: 1, unsureMembers: [] });
	});
});

describe("side effects of imported organizers", () => {
	it("are none on access, mail, tasks, public pages and figures", async () => {
		const { t, companyId, admin, eventId, lead, importOrganizers } = await setupOrganizers();
		await insertEvent(t, companyId, { eventStart: Date.parse("2026-10-06T14:15:00Z") });
		const participant = await insertUser(t, "participant@example.test");
		await insertRegistration(t, eventId, participant._id, "registered", PAST);
		const loadState = async () => ({
			figures: await Promise.all([
				admin.query(api.engagement.insight.events, { now: NOW }),
				admin.query(api.engagement.insight.attendanceDetail, { now: NOW }),
				admin.query(api.engagement.insight.students, { now: NOW }),
				admin.query(api.engagement.insight.companies, { now: NOW }),
				admin.query(api.engagement.insight.revenue, { now: NOW }),
			]),
			rows: await t.run(async (ctx) => ({
				organizers: await ctx.db.query("eventOrganizers").collect(),
				rights: await ctx.db.query("accessRights").collect(),
				scheduled: await ctx.db.system.query("_scheduled_functions").collect(),
			})),
		});
		const state = await loadState();
		await importOrganizers();
		expect(await loadState()).toEqual(state);

		const client = asUser(t, lead);
		await expect(
			client.query(api.events.queries.getEvent, { identifier: eventId }),
		).rejects.toThrow("Arrangementet ble ikke funnet.");
		await expect(
			client.query(api.events.registrations.queries.getByEventId, { eventIdentifier: eventId }),
		).rejects.toThrow();
		expect(await t.query(api.events.queries.getOrganizersByEventId, { id: eventId })).toEqual([]);
	});
});

describe("organizer removal", () => {
	it("clears the organizers, keeps the events, and allows a new import", async () => {
		const { admin, importOrganizers, loadEvent } = await setupOrganizers();
		const event = await loadEvent();
		await importOrganizers();
		expect(await admin.mutation(organizersApi.removeOrganizers, {})).toBe(1);
		expect(await loadEvent()).toEqual(event);
		expect(await importOrganizers()).toMatchObject({ linked: 1 });
	});

	it("clears a deleted event too", async () => {
		const { t, admin, eventId, importOrganizers, loadEvent } = await setupOrganizers();
		await importOrganizers();
		await t.run((ctx) => ctx.db.patch(eventId, { deletedAt: NOW }));
		expect(await admin.mutation(organizersApi.removeOrganizers, {})).toBe(1);
		expect((await loadEvent())?.importedOrganizers).toBeUndefined();
	});

	const removeArchive = async ({
		t,
		admin,
	}: Pick<Awaited<ReturnType<typeof setupOrganizers>>, "t" | "admin">) => {
		await admin.mutation(api.events.archive.remove.removeArchive, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
	};

	it("follows the event when the whole archive is removed", async () => {
		const context = await setupOrganizers();
		await context.importOrganizers();
		await removeArchive(context);
		expect(await context.loadEvent()).toBeNull();
	});

	it("clears the organizers of an event somebody has started to use", async () => {
		const context = await setupOrganizers();
		await context.importOrganizers();
		const participant = await insertUser(context.t, "participant@example.test");
		await insertRegistration(context.t, context.eventId, participant._id, "registered");
		await removeArchive(context);
		const event = await context.loadEvent();
		expect(event).not.toBeNull();
		expect(event?.importKey).toBeUndefined();
		expect(event?.importedOrganizers).toBeUndefined();
	});
});
