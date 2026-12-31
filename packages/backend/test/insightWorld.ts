import { vi } from "vitest";
import type { Doc, Id } from "../convex/_generated/dataModel";
import type { RegistrationChange } from "../convex/engagement/schema";
import {
	asUser,
	insertEvent,
	insertMember,
	insertStudent,
	insertUser,
	setup,
	type TestBackend,
} from "./fixtures";

const parseTime = (iso: string) => Date.parse(iso);
export const NOW = parseTime("2026-10-20T10:00:00Z");

type Attendance = NonNullable<Doc<"registrations">["attendanceStatus"]>;

const CHANGED_STATUS = {
	offered: "pending",
	accepted: "registered",
	expired: "waitlist",
} as const;

async function changeRegistration(
	t: TestBackend,
	eventId: Id<"events">,
	userId: Id<"users">,
	change: RegistrationChange,
	time: string,
	attendance?: Attendance,
) {
	const changedAt = parseTime(time);
	await t.run(async (ctx) => {
		const eventRegistrations = await ctx.db
			.query("registrations")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.collect();
		const row = eventRegistrations.find((registration) => registration.userId === userId);
		const log = (fromStatus?: Doc<"registrations">["status"]) =>
			ctx.db.insert("registrationLog", { eventId, userId, change, fromStatus, at: changedAt });
		if (change === "registered" || change === "waitlisted") {
			await ctx.db.insert("registrations", {
				eventId,
				userId,
				status: change === "registered" ? "registered" : "waitlist",
				registrationTime: changedAt,
				attendanceStatus: attendance,
			});
			await log();
			return;
		}
		if (!row) throw new Error("No registration to change");
		if (change === "unregistered" || change === "cleared") {
			await ctx.db.delete(row._id);
		} else {
			await ctx.db.patch(row._id, { status: CHANGED_STATUS[change], registrationTime: changedAt });
		}
		await log(row.status);
	});
}

async function markAttendance(
	t: TestBackend,
	eventId: Id<"events">,
	userId: Id<"users">,
	status: Attendance,
) {
	await t.run(async (ctx) => {
		const rows = await ctx.db
			.query("registrations")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.collect();
		const row = rows.find((registration) => registration.userId === userId);
		if (row) await ctx.db.patch(row._id, { attendanceStatus: status });
	});
}

type UserName =
	"u1" | "u2" | "u3" | "u4" | "u5" | "u6" | "u7" | "u8" | "u9" | "u10" | "u11" | "u12" | "u13";

export async function buildWorld() {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(parseTime("2025-03-01T00:00:00Z"));
	const { t, companyId: alpha } = await setup();
	const company = (await t.run((ctx) => ctx.db.get(alpha))) as Doc<"companies">;
	const { _id, _creationTime, ...fields } = company;
	const beta = await t.run((ctx) =>
		ctx.db.insert("companies", { ...fields, orgNumber: 111111111, name: "Beta" }),
	);
	const gamma = await t.run((ctx) =>
		ctx.db.insert("companies", { ...fields, orgNumber: 222222222, name: "Gamma" }),
	);

	const intern = await insertMember(t, "internal", "intern@example.com");

	const profiles: Array<[UserName, Partial<Doc<"students">>?]> = [
		["u1", { degree: "Bachelor", year: 2 }],
		["u2", { degree: "Bachelor", year: 3, studyProgram: "Design" }],
		["u3", { degree: "Master", year: 4 }],
		["u4", { degree: "Bachelor", year: 1 }],
		["u5", { degree: "Bachelor", year: 2, studyProgram: "Design" }],
		["u6", { degree: "Master", year: 5 }],
		["u7", { degree: "Årsstudium", year: 1 }],
		["u8", { degree: "PhD", year: 1 }],
		["u9", { degree: "Bachelor", year: 3 }],
		["u10", { degree: "Master", year: 5, graduatedAt: parseTime("2026-06-01T00:00:00Z") }],
		["u11", { degree: "Bachelor", year: 2 }],
		["u12", { degree: "Bachelor", year: 1 }],
		["u13"],
	];
	const u = {} as Record<UserName, Id<"users">>;
	for (const [name, profile] of profiles) {
		const user = await insertUser(t, `${name}@example.com`);
		u[name] = user._id;
		if (profile) await insertStudent(t, user._id, profile);
	}

	const insertCompanyEvent = (
		company: Id<"companies">,
		title: string,
		overrides: Partial<Doc<"events">>,
	) => insertEvent(t, company, { title, ...overrides });

	const a1 = await insertCompanyEvent(alpha, "A1", {
		participationLimit: 3,
		registrationOpens: parseTime("2026-09-20T10:00:00Z"),
		eventStart: parseTime("2026-10-06T16:00:00Z"),
	});
	await changeRegistration(t, a1, u.u1, "registered", "2026-09-21T09:00:00Z");
	await changeRegistration(t, a1, u.u2, "registered", "2026-09-21T10:00:00Z");
	await changeRegistration(t, a1, u.u5, "registered", "2026-09-22T10:00:00Z");
	await changeRegistration(t, a1, u.u4, "waitlisted", "2026-09-22T11:00:00Z");
	await changeRegistration(t, a1, u.u3, "registered", "2026-09-23T10:00:00Z").catch(
		() => undefined,
	);
	await changeRegistration(t, a1, u.u5, "unregistered", "2026-10-06T08:00:00Z");
	await changeRegistration(t, a1, u.u4, "offered", "2026-10-06T08:01:00Z");
	await changeRegistration(t, a1, u.u4, "accepted", "2026-10-06T09:00:00Z");
	await markAttendance(t, a1, u.u1, "confirmed");
	await markAttendance(t, a1, u.u2, "late");
	await markAttendance(t, a1, u.u4, "no_show");

	const a2 = await insertCompanyEvent(alpha, "A2", {
		participationLimit: 2,
		registrationOpens: parseTime("2026-09-01T10:00:00Z"),
		eventStart: parseTime("2026-09-15T16:00:00Z"),
	});
	await changeRegistration(t, a2, u.u6, "registered", "2026-09-02T10:00:00Z");
	await changeRegistration(t, a2, u.u7, "registered", "2026-09-02T11:00:00Z");
	await changeRegistration(t, a2, u.u9, "waitlisted", "2026-09-03T11:00:00Z");
	await changeRegistration(t, a2, u.u7, "unregistered", "2026-09-10T11:00:00Z");
	await changeRegistration(t, a2, u.u9, "offered", "2026-09-10T11:01:00Z");
	await changeRegistration(t, a2, u.u9, "expired", "2026-09-12T11:01:00Z");
	await changeRegistration(t, a2, u.u9, "offered", "2026-09-12T11:02:00Z");
	await changeRegistration(t, a2, u.u9, "accepted", "2026-09-12T12:00:00Z");
	await markAttendance(t, a2, u.u6, "confirmed");
	await markAttendance(t, a2, u.u9, "confirmed");

	const b1 = await insertCompanyEvent(beta, "B1", {
		participationLimit: 4,
		registrationOpens: parseTime("2026-10-01T10:00:00Z"),
		eventStart: parseTime("2026-10-14T16:00:00Z"),
	});
	await changeRegistration(t, b1, u.u1, "registered", "2026-10-02T10:00:00Z");
	await changeRegistration(t, b1, u.u9, "registered", "2026-10-02T11:00:00Z");
	await changeRegistration(t, b1, u.u10, "registered", "2026-10-03T11:00:00Z");
	await changeRegistration(t, b1, u.u11, "waitlisted", "2026-10-04T11:00:00Z");
	await changeRegistration(t, b1, u.u13, "registered", "2026-10-04T12:00:00Z");

	const b2 = await insertCompanyEvent(beta, "B2", {
		participationLimit: 2,
		registrationOpens: parseTime("2026-10-10T10:00:00Z"),
		eventStart: parseTime("2026-11-05T16:00:00Z"),
	});
	await changeRegistration(t, b2, u.u2, "registered", "2026-10-11T10:00:00Z");
	await changeRegistration(t, b2, u.u3, "registered", "2026-10-11T11:00:00Z");
	await changeRegistration(t, b2, u.u12, "waitlisted", "2026-10-12T11:00:00Z");
	await changeRegistration(t, b2, u.u11, "waitlisted", "2026-10-12T12:00:00Z");
	await changeRegistration(t, b2, u.u3, "unregistered", "2026-10-15T11:00:00Z");
	await changeRegistration(t, b2, u.u12, "offered", "2026-10-15T11:01:00Z");

	await insertCompanyEvent(gamma, "C1 not open", {
		participationLimit: 5,
		registrationOpens: parseTime("2026-10-25T10:00:00Z"),
		eventStart: parseTime("2026-12-01T16:00:00Z"),
	});
	await insertCompanyEvent(gamma, "Hidden", {
		published: false,
		registrationOpens: parseTime("2026-10-01T10:00:00Z"),
		eventStart: parseTime("2026-10-30T16:00:00Z"),
	});
	await insertCompanyEvent(gamma, "External", {
		externalEvent: true,
		registrationOpens: parseTime("2026-10-01T10:00:00Z"),
		eventStart: parseTime("2026-10-30T16:00:00Z"),
	});

	const a3 = await insertCompanyEvent(alpha, "A3", {
		participationLimit: 3,
		registrationOpens: parseTime("2026-02-01T10:00:00Z"),
		eventStart: parseTime("2026-03-10T16:00:00Z"),
	});
	await changeRegistration(t, a3, u.u1, "registered", "2026-02-05T10:00:00Z");
	await changeRegistration(t, a3, u.u2, "registered", "2026-02-06T10:00:00Z");
	await changeRegistration(t, a3, u.u9, "registered", "2026-02-07T10:00:00Z");
	await changeRegistration(t, a3, u.u9, "unregistered", "2026-03-09T20:00:00Z");
	await changeRegistration(t, a3, u.u4, "registered", "2026-03-09T21:00:00Z");
	await markAttendance(t, a3, u.u1, "confirmed");
	await markAttendance(t, a3, u.u4, "no_show");

	const b3 = await insertCompanyEvent(beta, "B3", {
		participationLimit: 2,
		registrationOpens: parseTime("2026-03-01T10:00:00Z"),
		eventStart: parseTime("2026-04-20T16:00:00Z"),
	});
	await changeRegistration(t, b3, u.u4, "registered", "2026-03-05T10:00:00Z");
	await changeRegistration(t, b3, u.u5, "registered", "2026-03-10T10:00:00Z");
	await changeRegistration(t, b3, u.u6, "waitlisted", "2026-03-12T10:00:00Z");
	await changeRegistration(t, b3, u.u4, "unregistered", "2026-04-10T10:00:00Z");
	await changeRegistration(t, b3, u.u6, "offered", "2026-04-10T10:01:00Z");
	await changeRegistration(t, b3, u.u6, "accepted", "2026-04-11T10:01:00Z");
	await changeRegistration(t, b3, u.u7, "registered", "2026-04-12T10:01:00Z").catch(
		() => undefined,
	);

	const c2 = await insertCompanyEvent(gamma, "C2", {
		participationLimit: 3,
		registrationOpens: parseTime("2026-04-25T10:00:00Z"),
		eventStart: parseTime("2026-05-12T16:00:00Z"),
	});
	await changeRegistration(t, c2, u.u1, "registered", "2026-04-26T10:00:00Z");
	await changeRegistration(t, c2, u.u3, "registered", "2026-04-26T11:00:00Z");

	const a4 = await insertCompanyEvent(alpha, "A4", {
		participationLimit: 2,
		registrationOpens: parseTime("2025-09-20T10:00:00Z"),
		eventStart: parseTime("2025-10-02T16:00:00Z"),
	});
	await changeRegistration(t, a4, u.u1, "registered", "2025-09-21T10:00:00Z");
	await changeRegistration(t, a4, u.u2, "registered", "2025-09-21T11:00:00Z");
	await changeRegistration(t, a4, u.u2, "unregistered", "2025-10-02T10:00:00Z");
	await markAttendance(t, a4, u.u1, "late");

	const b4 = await insertCompanyEvent(beta, "B4", {
		participationLimit: 2,
		registrationOpens: parseTime("2025-10-10T10:00:00Z"),
		eventStart: parseTime("2025-11-15T16:00:00Z"),
	});
	await changeRegistration(t, b4, u.u3, "registered", "2025-10-11T10:00:00Z");
	await changeRegistration(t, b4, u.u5, "registered", "2025-10-12T10:00:00Z");
	await changeRegistration(t, b4, u.u5, "unregistered", "2025-11-15T10:00:00Z");

	const a5 = await insertCompanyEvent(alpha, "A5", {
		participationLimit: 2,
		registrationOpens: parseTime("2025-02-01T10:00:00Z"),
		eventStart: parseTime("2025-02-20T16:00:00Z"),
	});
	await t.run(async (ctx) => {
		for (const user of [u.u1, u.u2, u.u3]) {
			await ctx.db.insert("registrations", {
				eventId: a5,
				userId: user,
				status: user === u.u3 ? "waitlist" : "registered",
				registrationTime: parseTime("2025-02-05T10:00:00Z"),
				attendanceStatus: user === u.u1 ? "confirmed" : undefined,
			});
		}
	});

	const b5 = await insertCompanyEvent(beta, "B5", {
		participationLimit: 2,
		registrationOpens: parseTime("2025-03-20T10:00:00Z"),
		eventStart: parseTime("2025-04-08T16:00:00Z"),
	});
	await changeRegistration(t, b5, u.u2, "registered", "2025-03-21T10:00:00Z");
	await changeRegistration(t, b5, u.u4, "registered", "2025-03-21T11:00:00Z");
	await changeRegistration(t, b5, u.u9, "waitlisted", "2025-03-22T11:00:00Z");
	await markAttendance(t, b5, u.u2, "no_show");
	await markAttendance(t, b5, u.u4, "confirmed");

	vi.useRealTimers();
	return {
		t,
		alpha,
		beta,
		gamma,
		u,
		events: { a1, a2, a3, a4, a5, b1, b2, b3, b4, b5, c2 },
		intern: asUser(t, intern),
	};
}
