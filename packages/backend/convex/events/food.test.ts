import { buildNameKey } from "@workspace/shared/utils";
import { describe, expect, it } from "vitest";
import {
	asUser,
	setupAdminAndEditor as fixture,
	getRefusalMessage,
	insertEvent,
	insertFoodItem,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";

const springEvent = new Date("2027-02-10T10:00:00Z").getTime();

describe("listFoodTaggingEvents", () => {
	it("refuses callers below admin", async () => {
		const { editor } = await fixture();
		await expect(
			getRefusalMessage(
				editor.query(api.events.food.listFoodTaggingEvents, { semester: "vår", year: 2027 }),
			),
		).resolves.toContain("Unauthorized");
	});

	it("returns the food choice, drafts included", async () => {
		const { t, companyId, admin } = await fixture();
		const sushi = await insertFoodItem(t, "sushi");
		const sushiEventId = await insertEvent(t, companyId, {
			eventStart: springEvent,
			foodItem: sushi,
		});
		const draft = await insertEvent(t, companyId, { eventStart: springEvent, published: false });
		await t.run((ctx) => ctx.db.delete(companyId));

		const events = await admin.query(api.events.food.listFoodTaggingEvents, {
			semester: "vår",
			year: 2027,
		});
		expect(events).toEqual([
			expect.objectContaining({
				_id: sushiEventId,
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

		const events = await admin.query(api.events.food.listFoodTaggingEvents, {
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
			getRefusalMessage(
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
			getRefusalMessage(
				admin.mutation(api.events.food.bulkAssignFoodItem, { eventIds: [], foodItem }),
			),
		).resolves.toContain("Velg mellom 1 og 200");
		await expect(
			getRefusalMessage(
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
			getRefusalMessage(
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
			getRefusalMessage(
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

describe("buildNameKey", () => {
	it.each([
		["🥪 Bánh mì", "banhmi"],
		["  Banh-Mi ", "banhmi"],
		["Kaffe og kake", "kaffeogkake"],
		["Smørbrød", "smørbrød"],
		["🍕", ""],
	])("keys %j as %j", (name, key) => {
		expect(buildNameKey(name)).toBe(key);
	});
});

describe("createFoodItem", () => {
	it("lets every internal member create an item and refuses students", async () => {
		const { t, editor } = await fixture();
		const student = asUser(t, await insertUser(t, "student@example.test"));

		const created = await editor.mutation(api.events.food.createFoodItem, { name: "Middag" });
		expect(await t.run((ctx) => ctx.db.get(created))).toMatchObject({ name: "Middag" });
		await expect(
			getRefusalMessage(student.mutation(api.events.food.createFoodItem, { name: "Lunsj" })),
		).resolves.toBeTruthy();
	});

	it("trims the name and reuses an item with the same key", async () => {
		const { t, admin } = await fixture();
		const banhMi = await insertFoodItem(t, "banh_mi");

		const created = await admin.mutation(api.events.food.createFoodItem, {
			name: "  Middag   fra  kantina ",
		});
		const duplicateId = await admin.mutation(api.events.food.createFoodItem, {
			name: "middag fra kantina",
		});
		const reused = await admin.mutation(api.events.food.createFoodItem, { name: "banh mi" });

		expect(duplicateId).toBe(created);
		expect(reused).toBe(banhMi);
		expect(await t.run((ctx) => ctx.db.get(created))).toMatchObject({
			name: "Middag fra kantina",
			nameKey: "middagfrakantina",
		});
	});

	it("refuses an empty name and one that is too long", async () => {
		const { admin } = await fixture();
		await expect(
			getRefusalMessage(admin.mutation(api.events.food.createFoodItem, { name: " 🍕 " })),
		).resolves.toContain("må ha et navn");
		await expect(
			getRefusalMessage(admin.mutation(api.events.food.createFoodItem, { name: "a".repeat(41) })),
		).resolves.toContain("maks 40 tegn");
	});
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
		expect(await getRefusalMessage(student.query(api.events.food.listFoodItems, {}))).toBeTruthy();
	});
});
