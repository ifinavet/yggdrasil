import { describe, expect, it, vi } from "vitest";
import { requireValue } from "../../test/fixtures";
import { buildWorld, NOW } from "../../test/insightWorld";
import type { Doc } from "../_generated/dataModel";
import { createOrganizerRoleLoader } from "../events/helper";
import { createCompanyLoader, loadCompanyWithLogo } from "../events/queries";
import { createStudentLookup, loadStudentDirectory } from "./queries";
import { loadStatsRows, refreshEventStats } from "./stats";

describe("loadStudentDirectory", () => {
	it("looks up students that are missing from the preloaded directory", async () => {
		const world = await buildWorld();
		const students = await world.t.run(async (ctx) => {
			const directory = await loadStudentDirectory(ctx, NOW);
			const userId = requireValue(world.u.u13);
			expect(directory.population.some((student) => student.userId === userId)).toBe(false);
			await ctx.db.insert("students", {
				userId,
				studyProgram: "Informatikk",
				year: 1,
				degree: "Bachelor",
			});
			return await directory.findStudents([{ userId }, { userId }]);
		});
		const userId = requireValue(world.u.u13);
		expect(students.map((student) => student.userId)).toEqual([userId, userId]);
	});
});

describe("createStudentLookup", () => {
	it("loads only requested profiles once while preserving repeated registrations and missing profiles", async () => {
		const world = await buildWorld();
		await world.t.run(async (ctx) => {
			const query = vi.spyOn(ctx.db, "query");
			const findStudents = createStudentLookup(ctx, NOW);
			expect(query).not.toHaveBeenCalled();
			const userId = world.u.u1;
			const missing = world.u.u13;
			if (!userId || !missing) throw new Error("Missing fixture users");
			const first = await findStudents([{ userId }, { userId: missing }, { userId }]);
			expect(first.map((student) => student.userId)).toEqual([userId, userId]);
			expect(query).toHaveBeenCalledTimes(2);
			expect(await findStudents([{ userId }, { userId: missing }])).toEqual([first[0]]);
			expect(query).toHaveBeenCalledTimes(2);
			query.mockRestore();
		});
	});
});

describe("loadStudentDirectory population", () => {
	it("keeps current students when old alumni exceed the former cap", async () => {
		const world = await buildWorld();
		const result = await world.t.run(async (ctx) => {
			const userId = requireValue(world.u.u13);
			for (let i = 0; i < 5001; i++) {
				await ctx.db.insert("students", {
					userId,
					studyProgram: "Informatikk",
					year: 5,
					degree: "Master",
					graduatedAt: NOW - 3000 * 24 * 60 * 60 * 1000,
				});
			}
			const newerId = await ctx.db.insert("students", {
				userId: requireValue(world.u.u1),
				studyProgram: "Informatikk",
				year: 2,
				degree: "Bachelor",
			});
			const directory = await loadStudentDirectory(ctx, NOW);
			const old = await directory.findStudents([{ userId }]);
			return {
				alumni: directory.population.filter((student) => student.userId === userId),
				newer: directory.population.some((student) => student._id === newerId),
				old: old.length,
			};
		});
		expect(result.newer).toBe(true);
		expect(result.alumni).toEqual([]);
		expect(result.old).toBe(1);
	});
});

describe("createCompanyLoader", () => {
	it("loads each company once and returns the same company data", async () => {
		const world = await buildWorld();
		await world.t.run(async (ctx) => {
			const load = createCompanyLoader(ctx);
			const first = load(world.alpha);
			expect(load(world.alpha)).toBe(first);
			expect(await first).toEqual(await loadCompanyWithLogo(ctx, world.alpha));
			expect(await load(world.beta)).toEqual(await loadCompanyWithLogo(ctx, world.beta));
		});
	});
});

describe("createOrganizerRoleLoader", () => {
	it("resolves the leading role per event and null where the user does not organize", async () => {
		const world = await buildWorld();
		const roles = await world.t.run(async (ctx) => {
			const userId = requireValue(world.u.u1);
			await ctx.db.insert("eventOrganizers", {
				eventId: world.events.a1,
				userId,
				role: "medhjelper",
			});
			await ctx.db.insert("eventOrganizers", {
				eventId: world.events.a1,
				userId,
				role: "hovedansvarlig",
			});
			await ctx.db.insert("eventOrganizers", {
				eventId: world.events.a2,
				userId,
				role: "medhjelper",
			});
			const loadRole = createOrganizerRoleLoader(ctx, userId);
			return await Promise.all([
				loadRole(world.events.a1),
				loadRole(world.events.a2),
				loadRole(world.events.b1),
			]);
		});
		expect(roles).toEqual(["hovedansvarlig", "medhjelper", null]);
	});
});

describe("loadStatsRows", () => {
	it("keys the stored stats of the events starting in the range by event", async () => {
		const world = await buildWorld();
		const keys = await world.t.run(async (ctx) => {
			for (const eventId of Object.values(world.events)) await refreshEventStats(ctx, eventId);
			const a1 = (await ctx.db.get(world.events.a1)) as Doc<"events">;
			const rows = await loadStatsRows(ctx, a1.eventStart, a1.eventStart + 1);
			return [...rows.entries()].map(([eventId, row]) => [eventId, row.eventId]);
		});
		expect(keys).toEqual([[world.events.a1, world.events.a1]]);
	});
});
