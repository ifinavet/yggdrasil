import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	DAY_IN_MS,
	type EventOverrides,
	grantRole,
	insertApplication,
	insertEvent,
	insertFoodItem,
	insertInternal,
	insertRegistration,
	insertSemester,
	insertUser,
	present,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { eventSlug } from "./slugs";

const SPRING = Date.parse("2027-02-09T15:15:00Z");
const TBD_SLUG = "v27-tbd-1RX2";
const TITLE = "Kodekveld med Fjordkode";
const TITLE_SLUG = /^v27-kodekveld-med-fjordkode-[0-9A-Z]{4}$/;

beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: SPRING - 60 * DAY_IN_MS }));
afterEach(() => vi.useRealTimers());

async function fixture() {
	const { t, companyId } = await setup({ transactionLimits: true });
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "admin");
	await insertInternal(t, user._id, "Bedriftskontakt");
	const admin = asUser(t, user);
	const foodItem = await insertFoodItem(t);
	const insert = (overrides: EventOverrides) =>
		insertEvent(t, companyId, { eventStart: SPRING, published: false, ...overrides });
	const storedSlug = async (id: Id<"events">) => (await storedEvent(t, id)).slug;
	const opened = async (identifier: string) =>
		(await t.query(api.events.queries.getEvent, { identifier }))._id;

	async function create(overrides: Partial<Doc<"events">> = {}) {
		const before = new Set((await allEvents(t)).map(({ _id }) => _id));
		await admin.mutation(api.events.mutations.create, {
			title: TITLE,
			teaser: "Teaser",
			description: "Beskrivelse",
			eventStart: SPRING,
			registrationOpens: SPRING - DAY_IN_MS,
			participationLimit: 10,
			location: "Ole-Johan Dahls hus",
			language: "Norsk",
			ageRestriction: "",
			externalEvent: false,
			hostingCompany: companyId,
			published: false,
			organizers: [],
			...overrides,
			foodItem,
		});
		return present((await allEvents(t)).find(({ _id }) => !before.has(_id)))._id;
	}

	async function update(id: Id<"events">, overrides: Partial<Doc<"events">> = {}) {
		const event = await storedEvent(t, id);
		await admin.mutation(api.events.mutations.update, {
			id,
			title: event.title,
			teaser: event.teaser,
			description: event.description,
			eventStart: event.eventStart,
			registrationOpens: event.registrationOpens,
			participationLimit: event.participationLimit,
			location: event.location,
			language: event.language,
			ageRestriction: event.ageRestriction,
			externalEvent: event.externalEvent,
			hostingCompany: event.hostingCompany,
			published: event.published,
			organizers: [],
			...overrides,
			foodItem,
		});
	}

	const setPublished = (ids: Id<"events">[], newPublishedStatus: boolean) =>
		admin.mutation(api.events.mutations.updatePublishedStatus, { ids, newPublishedStatus });

	return { t, userId: user._id, admin, insert, storedSlug, opened, create, update, setPublished };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function storedEvent(t: TestBackend, id: Id<"events">) {
	return present(await t.run((ctx) => ctx.db.get(id)));
}

function allEvents(t: TestBackend) {
	return t.run((ctx) => ctx.db.query("events").collect());
}

describe("eventSlug", () => {
	it.each([
		["2027-02-09T15:15:00Z", "v27"],
		["2027-07-31T12:00:00Z", "v27"],
		["2027-08-01T12:00:00Z", "h27"],
		["2026-12-31T23:30:00Z", "v27"],
	])("prefixes an event starting %s with %s", (start, prefix) => {
		expect(eventSlug({ title: "Bedpres", eventStart: Date.parse(start) })).toMatch(
			new RegExp(`^${prefix}-bedpres-`),
		);
	});
});

describe("new events", () => {
	it("gives each event with the same title and term its own link", async () => {
		const { storedSlug, opened, create } = await fixture();
		const ids = [
			await create({ published: true }),
			await create({ published: true }),
			await create({ published: true }),
		];

		const slugs = await Promise.all(ids.map(storedSlug));
		expect(slugs[0]).toMatch(TITLE_SLUG);
		expect(slugs).toEqual([slugs[0], `${slugs[0]}-2`, `${slugs[0]}-3`]);
		expect(await Promise.all(slugs.map((slug) => opened(present(slug))))).toEqual(ids);
	});

	it.each(["TBD", "tbd", "TBD Fjordkode", " "])(
		"uses the id as slug while the title is %j",
		async (title) => {
			const { storedSlug, create } = await fixture();
			const first = await create({ title });
			const second = await create({ title });

			expect(await storedSlug(first)).toBe(first);
			expect(await storedSlug(second)).toBe(second);
		},
	);

	it("does not take the slug of a deleted event that can be restored", async () => {
		const { t, storedSlug, create } = await fixture();
		const deleted = await create();
		await t.run((ctx) => ctx.db.patch(deleted, { deletedAt: Date.now() }));

		expect(await storedSlug(await create())).toBe(`${await storedSlug(deleted)}-2`);
	});
});

describe("events from the semester plan", () => {
	it("get their own link, and a slug from their real title when published", async () => {
		const { t, admin, storedSlug, opened, update } = await fixture();
		const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
		const [first, second] = await Promise.all(
			["2027-02-09", "2027-02-16"].map(async (assignedDate) => {
				const applicationId = await insertApplication(t, semesterId, {
					status: "confirmed",
					assignedDate,
					orgNumber: "123456789",
				});
				return admin.mutation(api.semesterPlanning.applications.mutations.createEvent, {
					applicationId,
				});
			}),
		);
		const ids = [present(first), present(second)] as const;
		expect(await Promise.all(ids.map(storedSlug))).toEqual(ids);

		await update(ids[0], { title: TITLE, published: true });
		await update(ids[1], { title: TITLE, published: true });

		const slugs = await Promise.all(ids.map(storedSlug));
		expect(slugs[0]).toMatch(TITLE_SLUG);
		expect(slugs[1]).toBe(`${slugs[0]}-2`);
		expect(await Promise.all(slugs.map((slug) => opened(present(slug))))).toEqual(ids);
		expect(await Promise.all(ids.map(opened))).toEqual(ids);
	});
});

describe("events published with a unique slug", () => {
	it.each([
		["a title slug", "v27-gammel-tittel-ABCD"],
		["a placeholder slug", TBD_SLUG],
	])("keep %s through edits, unpublishing and republishing", async (_, slug) => {
		const { admin, insert, storedSlug, opened, update, setPublished } = await fixture();
		const forms = api.feedback.forms.mutations;
		const formId = await admin.mutation(forms.saveDraft, {
			name: "Feedback",
			fields: [{ key: "rating", type: "rating", label: "Hvordan var det?", required: true }],
		});
		await admin.mutation(forms.publish, { formId });
		await admin.mutation(forms.setDefault, { formId });
		const id = await insert({ title: TITLE, slug, published: true, feedbackEnabled: true });

		await update(id, { title: "Ny tittel" });
		await update(id, { published: false });
		await update(id, { title: "Enda en tittel" });
		await setPublished([id], true);
		await setPublished([id], false);
		await update(id, { published: true });

		expect(await storedSlug(id)).toBe(slug);
		expect(await opened(slug)).toBe(id);
	});

	it.each<[string, EventOverrides, (f: Fixture, eventId: Id<"events">) => Promise<unknown>]>([
		[
			"its registration opened",
			{},
			({ t }, eventId) =>
				t.run((ctx) =>
					ctx.db.insert("eventRegistrationOpenNotices", { eventId, registrationOpens: 0 }),
				),
		],
		[
			"a student registered",
			{},
			({ t, userId }, eventId) => insertRegistration(t, eventId, userId, "registered"),
		],
		["it is external", { externalEvent: true }, async () => null],
	])("keep a placeholder slug while unpublished when %s", async (_, overrides, publishTrace) => {
		const f = await fixture();
		const id = await f.insert({ slug: TBD_SLUG, ...overrides });
		await publishTrace(f, id);

		await f.update(id, { title: TITLE, published: true });

		expect(await f.storedSlug(id)).toBe(TBD_SLUG);
	});
});

describe("a placeholder slug published without registrations or feedback", () => {
	it.each(["update", "updatePublishedStatus"])("survives unpublishing through %s", async (path) => {
		const { t, insert, storedSlug, update, setPublished } = await fixture();
		const id = await insert({ slug: TBD_SLUG, title: TITLE, published: true });

		if (path === "update") await update(id, { published: false });
		else await setPublished([id], false);
		await update(id, { title: "Ny tittel" });
		await t.mutation(internal.events.slugs.repairSlugs, {
			oneBatchOnly: true,
			cursor: null,
			dryRun: false,
		});
		await setPublished([id], true);

		expect(await storedSlug(id)).toBe(TBD_SLUG);
	});
});

describe("stored duplicates before any repair", () => {
	it("opens the published event a shared slug opens today", async () => {
		const { insert, opened } = await fixture();
		const first = await insert({ slug: TBD_SLUG, published: true });
		await insert({ slug: TBD_SLUG, published: true });
		await insert({ slug: TBD_SLUG });

		expect(await opened(TBD_SLUG)).toBe(first);
	});

	it("opens each listed event by its id when they share a slug", async () => {
		const { t, insert, opened } = await fixture();
		const ids = [
			await insert({ slug: TBD_SLUG, published: true }),
			await insert({ slug: TBD_SLUG, published: true }),
		];

		const listed = await t.query(api.events.queries.getUpcoming, { n: 5 });

		expect(await Promise.all(listed.map(({ _id }) => opened(_id)))).toEqual(ids);
	});

	it("opens the published event when an older draft shares its slug", async () => {
		const { insert, opened } = await fixture();
		await insert({ slug: TBD_SLUG, title: "TBD" });
		const published = await insert({ slug: TBD_SLUG, published: true });

		expect(await opened(TBD_SLUG)).toBe(published);
	});

	it("still hides an unpublished event from the public", async () => {
		const { insert, opened } = await fixture();
		await insert({ slug: TBD_SLUG });

		await expect(opened(TBD_SLUG)).rejects.toThrow("Arrangementet ble ikke funnet.");
	});

	it("moves a draft to its own slug when it is saved or published", async () => {
		const { insert, storedSlug, opened, update, setPublished } = await fixture();
		const published = await insert({ slug: TBD_SLUG, published: true });
		const saved = await insert({ slug: TBD_SLUG, title: "TBD" });
		const bulk = [
			await insert({ slug: TBD_SLUG, title: TITLE }),
			await insert({ slug: TBD_SLUG, title: TITLE }),
		];

		await update(saved);
		await setPublished(bulk, true);

		expect(await storedSlug(published)).toBe(TBD_SLUG);
		expect(await storedSlug(saved)).toBe(saved);
		const [first, second] = await Promise.all(bulk.map(storedSlug));
		expect(first).toMatch(TITLE_SLUG);
		expect(second).toBe(`${first}-2`);
		expect(await opened(TBD_SLUG)).toBe(published);
	});

	it("gives only the later published event a new slug when it is saved", async () => {
		const { insert, storedSlug, update } = await fixture();
		const first = await insert({ slug: TBD_SLUG, published: true, title: TITLE });
		const second = await insert({ slug: TBD_SLUG, published: true, title: TITLE });

		await update(first);
		await update(second);

		expect(await storedSlug(first)).toBe(TBD_SLUG);
		expect(await storedSlug(second)).toMatch(TITLE_SLUG);
	});
});

describe("updatePublishedStatus", () => {
	it("leaves the slug alone when it unpublishes", async () => {
		const { t, insert, setPublished } = await fixture();
		const id = await insert({ slug: TBD_SLUG, published: true });

		await setPublished([id], false);

		expect(await storedEvent(t, id)).toMatchObject({ slug: TBD_SLUG, published: false });
	});

	it("refuses an event that is deleted", async () => {
		const { t, insert, setPublished } = await fixture();
		const id = await insert({});
		await t.run((ctx) => ctx.db.patch(id, { deletedAt: Date.now() }));

		await expect(setPublished([id], true)).rejects.toThrow("Arrangementet ble ikke funnet.");
	});
});

describe("repairSlugs", () => {
	const repair = (t: TestBackend, dryRun = false) =>
		t.mutation(internal.events.slugs.repairSlugs, { oneBatchOnly: true, cursor: null, dryRun });

	async function duplicates() {
		const f = await fixture();
		const draft = await f.insert({ slug: TBD_SLUG, title: "TBD" });
		const live = await f.insert({ slug: TBD_SLUG, title: TITLE, published: true });
		const second = await f.insert({ slug: TBD_SLUG, title: TITLE, published: true });
		const third = await f.insert({ slug: TBD_SLUG, title: TITLE, published: true });
		const untouched = await f.insert({ slug: "v27-unik-ABCD", title: "Unik", published: true });
		const missing = await f.insert({ title: "Uten slug", published: true });
		const deleted = await f.insert({ slug: TBD_SLUG, title: "TBD", deletedAt: Date.now() });
		return { ...f, draft, live, second, third, untouched, missing, deleted };
	}

	it("gives every event its own slug and keeps the links that work today", async () => {
		const f = await duplicates();
		expect(await f.opened(TBD_SLUG)).toBe(f.live);

		await repair(f.t);

		expect(await f.storedSlug(f.live)).toBe(TBD_SLUG);
		expect(await f.storedSlug(f.untouched)).toBe("v27-unik-ABCD");
		expect(await f.storedSlug(f.draft)).toBe(f.draft);
		expect(await f.storedSlug(f.deleted)).toBe(f.deleted);
		expect(await f.storedSlug(f.second)).toMatch(TITLE_SLUG);
		expect(await f.storedSlug(f.third)).toBe(`${await f.storedSlug(f.second)}-2`);
		expect(await f.storedSlug(f.missing)).toMatch(/^v27-uten-slug-/);
		const events = await allEvents(f.t);
		expect(new Set(events.map(({ slug }) => slug)).size).toBe(events.length);
		for (const { _id, slug, published } of events) {
			if (published) expect(await f.opened(present(slug))).toBe(_id);
		}
	});

	it("leaves a slug that only deleted events share with one of them", async () => {
		const { t, insert, storedSlug } = await fixture();
		const deleted = { slug: "v27-unik-ABCD", title: TITLE, deletedAt: Date.now() };
		const first = await insert(deleted);
		const second = await insert(deleted);

		await repair(t);

		expect(await storedSlug(first)).toBe("v27-unik-ABCD");
		expect(await storedSlug(second)).toMatch(TITLE_SLUG);
	});

	it("changes only slugs, and nothing on a second run", async () => {
		const f = await duplicates();
		const before = await allEvents(f.t);

		await repair(f.t);
		const repaired = await allEvents(f.t);
		await repair(f.t);

		const withoutSlug = ({ slug, ...event }: Doc<"events">) => event;
		expect(repaired.map(withoutSlug)).toEqual(before.map(withoutSlug));
		expect(await allEvents(f.t)).toEqual(repaired);
	});

	it("runs in batches through the migration runner", async () => {
		const { t, insert, storedSlug, opened } = await fixture();
		const drafts = await Promise.all(
			Array.from({ length: 45 }, () => insert({ slug: TBD_SLUG, title: "TBD" })),
		);
		const live = await insert({ slug: TBD_SLUG, title: TITLE, published: true });

		await t.mutation(internal.migrations.run, { fn: "events/slugs:repairSlugs" });
		await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(0));

		expect(await Promise.all(drafts.map(storedSlug))).toEqual(drafts);
		expect(await opened(TBD_SLUG)).toBe(live);
	});

	it("writes nothing on a dry run", async () => {
		const f = await duplicates();
		const before = await allEvents(f.t);

		await expect(repair(f.t, true)).rejects.toThrow();

		expect(await allEvents(f.t)).toEqual(before);
	});

	it("gives an event with no slug and no real title its id", async () => {
		const { t, insert, storedSlug } = await fixture();
		const id = await insert({ title: "TBD" });

		await repair(t);

		expect(await storedSlug(id)).toBe(id);
	});
});
