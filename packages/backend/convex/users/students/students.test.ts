import {
	calculateNextStudy,
	clampStudyYear,
	findStudentProfileIssue,
	listDegrees,
	listYears,
	pickFittingDegree,
} from "@workspace/shared/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	HOUR_IN_MS,
	insertStudent,
	insertUser,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const NOW = Date.UTC(2026, 8, 27);
const HEALTH = "Digitalisering i helsesektoren";
const PROGRAMMING = "Informatikk: programmering og systemarkitektur";

afterEach(() => {
	vi.useRealTimers();
});

function getStudent(t: TestBackend, id: Id<"students">) {
	return t.run((ctx) => ctx.db.get(id));
}

it("returns no profile for an authenticated user without a student record", async () => {
	const { t } = await setup();
	const user = await insertUser(t, "member@uio.no");
	await expect(
		asUser(t, user).query(api.users.students.queries.getCurrent, { allowMissing: true }),
	).resolves.toBeNull();
	await expect(asUser(t, user).query(api.users.students.queries.getCurrent, {})).rejects.toThrow(
		"Fant ingen studentprofil",
	);
	await expect(
		t.query(api.users.students.queries.getCurrent, { allowMissing: true }),
	).rejects.toThrow(/Unauthorized/);
});

describe("findStudentProfileIssue", () => {
	it("accepts a valid profile", () => {
		expect(findStudentProfileIssue({ studyProgram: HEALTH, degree: "Master", year: 4 })).toBeNull();
	});

	it("rejects unknown programs, degrees the program lacks and years outside the degree", () => {
		expect(
			findStudentProfileIssue({ studyProgram: "Ukjent", degree: "Bachelor", year: 1 })?.field,
		).toBe("studyProgram");
		expect(findStudentProfileIssue({ studyProgram: HEALTH, degree: "Bachelor", year: 3 })).toEqual({
			field: "degree",
			message: `${HEALTH} tilbys ikke som Bachelor.`,
		});
		expect(findStudentProfileIssue({ studyProgram: HEALTH, degree: "Master", year: 2 })).toEqual({
			field: "year",
			message: "År må være mellom 4 og 5 for Master.",
		});
	});

	it("fits a degree to the program and a year to the degree", () => {
		expect(pickFittingDegree(HEALTH, "Bachelor")).toBe("Master");
		expect(pickFittingDegree(HEALTH, "PhD")).toBe("PhD");
		expect(clampStudyYear("Master", 1)).toBe(4);
		expect(clampStudyYear("Bachelor", 5)).toBe(3);
		expect(clampStudyYear("Bachelor", 2)).toBe(2);
	});

	it("offers every degree for unknown programs and the years of each degree", () => {
		expect(listDegrees("Ukjent")).toHaveLength(4);
		expect(listYears("Master")).toEqual([4, 5]);
		expect(listYears("Årsstudium")).toEqual([1]);
	});

	it("suggests a master after a bachelor and the last year of other degrees", () => {
		expect(calculateNextStudy({ studyProgram: PROGRAMMING, degree: "Bachelor", year: 3 })).toEqual({
			studyProgram: PROGRAMMING,
			degree: "Master",
			year: 4,
		});
		expect(calculateNextStudy({ studyProgram: HEALTH, degree: "Master", year: 5 })).toEqual({
			studyProgram: HEALTH,
			degree: "Master",
			year: 5,
		});
		expect(calculateNextStudy({ studyProgram: "Ukjent", degree: "Årsstudium", year: 1 })).toEqual({
			studyProgram: "Ukjent",
			degree: "Årsstudium",
			year: 1,
		});
	});
});

describe("updateYear", () => {
	it("moves current students up and graduates those in their last year", async () => {
		vi.useFakeTimers({ now: NOW - HOUR_IN_MS, toFake: ["Date"] });
		const { t } = await setup();
		const user = await insertUser(t, "a@example.com");
		const second = await insertStudent(t, user._id, { year: 2 });
		const last = await insertStudent(t, user._id, { year: 3 });
		const graduated = await insertStudent(t, user._id, { year: 3, graduatedAt: 1 });
		const phd = await insertStudent(t, user._id, { degree: "PhD", year: 5 });

		vi.setSystemTime(NOW);
		await t.mutation(internal.users.students.mutations.updateYear, {});

		expect(await getStudent(t, second)).toMatchObject({ year: 3 });
		expect((await getStudent(t, second))?.graduatedAt).toBeUndefined();
		expect(await getStudent(t, last)).toMatchObject({ year: 3, graduatedAt: NOW });
		expect(await getStudent(t, graduated)).toMatchObject({ year: 3, graduatedAt: 1 });
		const phdStudent = await getStudent(t, phd);
		expect(phdStudent?.year).toBe(5);
		expect(phdStudent?.graduatedAt).toBeUndefined();
	});
});

describe("profile updates", () => {
	it("refuses a profile the program does not offer", async () => {
		const { t } = await setup();
		const user = await insertUser(t, "a@example.com");
		await insertStudent(t, user._id);

		expect(
			await getRefusalMessage(
				asUser(t, user).mutation(api.users.students.mutations.updateCurrent, {
					studyProgram: HEALTH,
					degree: "Bachelor",
					year: 3,
				}),
			),
		).toBe(`${HEALTH} tilbys ikke som Bachelor.`);
	});

	it("brings a graduated student back when they update their profile", async () => {
		const { t } = await setup();
		const user = await insertUser(t, "a@example.com");
		const student = await insertStudent(t, user._id, { year: 3, graduatedAt: 1 });

		await asUser(t, user).mutation(api.users.students.mutations.updateCurrent, {
			studyProgram: PROGRAMMING,
			degree: "Master",
			year: 4,
		});

		const updated = await getStudent(t, student);
		expect(updated).toMatchObject({ degree: "Master", year: 4 });
		expect(updated?.graduatedAt).toBeUndefined();
	});

	it("lets an admin correct another student and clears graduation", async () => {
		const { t } = await setup();
		const admin = await insertUser(t, "admin@example.com");
		await grantRole(t, admin._id, "admin");
		const user = await insertUser(t, "a@example.com");
		const student = await insertStudent(t, user._id, { year: 5, graduatedAt: 1 });

		await asUser(t, admin).mutation(api.users.students.mutations.update, {
			id: student,
			studyProgram: HEALTH,
			degree: "Master",
			year: 5,
		});

		const updated = await getStudent(t, student);
		expect(updated).toMatchObject({ studyProgram: HEALTH, degree: "Master" });
		expect(updated?.graduatedAt).toBeUndefined();
	});
});

describe("graduatedProfile", () => {
	it("suggests the next degree to a graduated student", async () => {
		const { t } = await setup();
		const user = await insertUser(t, "a@example.com");
		await insertStudent(t, user._id, { studyProgram: PROGRAMMING, year: 3, graduatedAt: 1 });

		expect(await asUser(t, user).query(api.users.students.queries.graduatedProfile, {})).toEqual({
			studyProgram: PROGRAMMING,
			degree: "Master",
			year: 4,
		});
	});

	it("returns null for a current student, a user without a profile and a signed out visitor", async () => {
		const { t } = await setup();
		const current = await insertUser(t, "a@example.com");
		await insertStudent(t, current._id, { year: 2 });
		const unprofiledUser = await insertUser(t, "b@example.com");

		expect(
			await asUser(t, current).query(api.users.students.queries.graduatedProfile, {}),
		).toBeNull();
		expect(
			await asUser(t, unprofiledUser).query(api.users.students.queries.graduatedProfile, {}),
		).toBeNull();
		expect(await t.query(api.users.students.queries.graduatedProfile, {})).toBeNull();
	});
});

describe("missingProfile", () => {
	it("asks a user without a student record to create one, then stops once it exists", async () => {
		const { t } = await setup();
		const user = await insertUser(t, "a@example.com");
		const student = asUser(t, user);

		expect(await student.query(api.users.students.queries.missingProfile, {})).toEqual({
			externalId: user.externalId,
		});

		await student.mutation(api.users.students.mutations.createByExternalId, {
			externalId: user.externalId,
			studyProgram: PROGRAMMING,
			degree: "Bachelor",
			year: 2,
		});

		expect(await student.query(api.users.students.queries.missingProfile, {})).toBeNull();
	});

	it("returns null for a signed out visitor and a signed-in user not yet synced", async () => {
		const { t } = await setup();

		expect(await t.query(api.users.students.queries.missingProfile, {})).toBeNull();
		expect(
			await t
				.withIdentity({ subject: "user_not_synced" })
				.query(api.users.students.queries.missingProfile, {}),
		).toBeNull();
	});
});
