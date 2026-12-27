import { nameKey } from "@workspace/shared/utils";
import { describe, expect, it, vi } from "vitest";
import {
	asUser,
	setupAdminAndEditor as fixture,
	grantRole,
	insertApplication,
	insertEvent,
	insertFoodItem,
	insertSemester,
	insertUser,
	refusalMessageFrom,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";

const springEvent = new Date("2027-02-10T10:00:00Z").getTime();

const { clearText } = api.events.food;

describe("clearText", () => {
	it("removes the old text and keeps the choice, deleted rows included", async () => {
		vi.useFakeTimers();
		const { t, companyId, admin } = await fixture();
		const user = await insertUser(t, "leder@example.test");
		await grantRole(t, user._id, "super-admin");
		const sushi = await insertFoodItem(t, "sushi");
		const semesterId = await insertSemester(t);
		const [chosen, textOnly, deleted, application] = [
			await insertEvent(t, companyId, { food: "Sushi", foodItem: sushi, foodGuessed: true }),
			await insertEvent(t, companyId, { food: "Mer info kommer" }),
			await insertEvent(t, companyId, { food: "Pizza", deletedAt: 1 }),
			await insertApplication(t, semesterId, { food: "Pizza", foodItem: sushi }),
		];

		expect(await refusalMessageFrom(admin.mutation(clearText, {}))).toContain("Unauthorized");
		await asUser(t, user).mutation(clearText, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		vi.useRealTimers();

		for (const id of [chosen, textOnly, deleted, application]) {
			const row = await t.run((ctx) => ctx.db.get(id));
			expect(row).not.toBeNull();
			expect(row).not.toHaveProperty("food");
			expect(row).not.toHaveProperty("foodGuessed");
		}
		for (const id of [chosen, application]) {
			expect((await t.run((ctx) => ctx.db.get(id)))?.foodItem).toBe(sushi);
		}
	});
});

describe("eventsForFoodTagging", () => {
	it("refuses callers below admin", async () => {
		const { editor } = await fixture();
		await expect(
			refusalMessageFrom(
				editor.query(api.events.food.eventsForFoodTagging, { semester: "vår", year: 2027 }),
			),
		).resolves.toContain("Unauthorized");
	});

	it("returns the food choice, drafts included", async () => {
		const { t, companyId, admin } = await fixture();
		const sushi = await insertFoodItem(t, "sushi");
		const chosen = await insertEvent(t, companyId, {
			eventStart: springEvent,
			foodItem: sushi,
		});
		const draft = await insertEvent(t, companyId, { eventStart: springEvent, published: false });
		await t.run((ctx) => ctx.db.delete(companyId));

		const events = await admin.query(api.events.food.eventsForFoodTagging, {
			semester: "vår",
			year: 2027,
		});
		expect(events).toEqual([
			expect.objectContaining({
				_id: chosen,
				foodItem: sushi,
				companyName: null,
			}),
			expect.objectContaining({
				_id: draft,
				published: false,
				foodItem: null,
			}),
		]);
	});

	it("includes the company name", async () => {
		const { t, companyId, admin } = await fixture();
		await insertEvent(t, companyId, { eventStart: springEvent });

		const events = await admin.query(api.events.food.eventsForFoodTagging, {
			semester: "vår",
			year: 2027,
		});
		expect(events).toEqual([expect.objectContaining({ companyName: "Testbedrift" })]);
	});
});

describe("bulkAssignFoodItem", () => {
	it("refuses callers below admin", async () => {
		const { t, companyId, editor } = await fixture();
		const eventId = await insertEvent(t, companyId);
		const foodItem = await insertFoodItem(t);
		await expect(
			refusalMessageFrom(
				editor.mutation(api.events.food.bulkAssignFoodItem, {
					eventIds: [eventId],
					foodItem,
				}),
			),
		).resolves.toContain("Unauthorized");
	});

	it("refuses an empty selection and one above the cap", async () => {
		const { t, companyId, admin } = await fixture();
		const eventId = await insertEvent(t, companyId);
		const foodItem = await insertFoodItem(t);
		await expect(
			refusalMessageFrom(
				admin.mutation(api.events.food.bulkAssignFoodItem, { eventIds: [], foodItem }),
			),
		).resolves.toContain("Velg mellom 1 og 200");
		await expect(
			refusalMessageFrom(
				admin.mutation(api.events.food.bulkAssignFoodItem, {
					eventIds: Array.from({ length: 201 }, () => eventId),
					foodItem,
				}),
			),
		).resolves.toContain("Velg mellom 1 og 200");
	});

	it("refuses a missing event", async () => {
		const { t, companyId, admin } = await fixture();
		const eventId = await insertEvent(t, companyId);
		const foodItem = await insertFoodItem(t);
		await t.run((ctx) => ctx.db.delete(eventId));
		await expect(
			refusalMessageFrom(
				admin.mutation(api.events.food.bulkAssignFoodItem, { eventIds: [eventId], foodItem }),
			),
		).resolves.toContain("ble ikke funnet");
	});

	it("refuses a missing food item", async () => {
		const { t, companyId, admin } = await fixture();
		const eventId = await insertEvent(t, companyId);
		const foodItem = await insertFoodItem(t);
		await t.run((ctx) => ctx.db.delete(foodItem));
		await expect(
			refusalMessageFrom(
				admin.mutation(api.events.food.bulkAssignFoodItem, { eventIds: [eventId], foodItem }),
			),
		).resolves.toContain("Fant ikke matvalget");
	});

	it("sets the food item", async () => {
		const { t, companyId, admin } = await fixture();
		const cake = await insertFoodItem(t, "cake");
		const burritos = await insertFoodItem(t, "burritos");
		const first = await insertEvent(t, companyId, { foodItem: cake });
		const second = await insertEvent(t, companyId);

		const count = await admin.mutation(api.events.food.bulkAssignFoodItem, {
			eventIds: [first, second],
			foodItem: burritos,
		});

		expect(count).toBe(2);
		for (const id of [first, second]) {
			const event = await t.run((ctx) => ctx.db.get(id));
			expect(event?.foodItem).toBe(burritos);
		}
	});
});

describe("nameKey", () => {
	it.each([
		["🥪 Bánh mì", "banhmi"],
		["  Banh-Mi ", "banhmi"],
		["Kaffe og kake", "kaffeogkake"],
		["Smørbrød", "smørbrød"],
		["🍕", ""],
	])("keys %j as %j", (name, key) => {
		expect(nameKey(name)).toBe(key);
	});
});

describe("createFoodItem", () => {
	it("lets every internal member create an item and refuses students", async () => {
		const { t, editor } = await fixture();
		const student = asUser(t, await insertUser(t, "student@example.test"));

		const created = await editor.mutation(api.events.food.createFoodItem, { name: "Middag" });
		expect(await t.run((ctx) => ctx.db.get(created))).toMatchObject({ name: "Middag" });
		await expect(
			refusalMessageFrom(student.mutation(api.events.food.createFoodItem, { name: "Lunsj" })),
		).resolves.toBeTruthy();
	});

	it("trims the name and reuses an item with the same key", async () => {
		const { t, admin } = await fixture();
		const banhMi = await insertFoodItem(t, "banh_mi");

		const created = await admin.mutation(api.events.food.createFoodItem, {
			name: "  Middag   fra  kantina ",
		});
		const again = await admin.mutation(api.events.food.createFoodItem, {
			name: "middag fra kantina",
		});
		const reused = await admin.mutation(api.events.food.createFoodItem, { name: "banh mi" });

		expect(again).toBe(created);
		expect(reused).toBe(banhMi);
		expect(await t.run((ctx) => ctx.db.get(created))).toMatchObject({
			name: "Middag fra kantina",
			nameKey: "middagfrakantina",
		});
	});

	it("refuses an empty name and one that is too long", async () => {
		const { admin } = await fixture();
		await expect(
			refusalMessageFrom(admin.mutation(api.events.food.createFoodItem, { name: " 🍕 " })),
		).resolves.toContain("må ha et navn");
		await expect(
			refusalMessageFrom(admin.mutation(api.events.food.createFoodItem, { name: "a".repeat(41) })),
		).resolves.toContain("maks 40 tegn");
	});
});

it("tells open tabs that the old job is done", async () => {
	const { editor } = await fixture();
	expect(await editor.query(api.events.food.backfillPending, {})).toBe(false);
});

describe("listFoodItems", () => {
	it("lists items sorted by name for internal members", async () => {
		const { t, editor } = await fixture();
		await insertFoodItem(t, "sushi");
		await t.run((ctx) => ctx.db.insert("foodItems", { name: "Annet", nameKey: "annet" }));

		const items = await editor.query(api.events.food.listFoodItems, {});
		expect(items.map(({ name }) => name)).toEqual(["Annet", "🍣 Sushi"]);
	});

	it("refuses students", async () => {
		const { t } = await setup();
		const student = asUser(t, await insertUser(t, "student@example.test"));
		expect(await refusalMessageFrom(student.query(api.events.food.listFoodItems, {}))).toBeTruthy();
	});
});
