/// <reference types="vite/client" />

import batchWorkerTest from "@convex-dev/batch-worker/test";
import rateLimiter from "@convex-dev/rate-limiter/test";
import resendTest from "@convex-dev/resend/test";
import workflowTest from "@convex-dev/workflow/test";
import workpoolTest from "@convex-dev/workpool/test";
import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import type { FoodItem } from "@workspace/shared/events/food";
import { NO_POSITION } from "@workspace/shared/organization/position";
import { DAY_MS } from "@workspace/shared/time";
import type { WithoutSystemFields } from "convex/server";
import { ConvexError } from "convex/values";
import { convexTest } from "convex-test";
import { vi } from "vitest";
import type { Doc, Id } from "../convex/_generated/dataModel";
import type { MutationCtx } from "../convex/_generated/server";
import type { AccessRole } from "../convex/auth/accessRights";
import { guardDatabaseWriter } from "../convex/deletions/database";
import { ensureBuiltInFoodItem } from "../convex/events/food";
import type { MutationCtx as LiveMutationCtx } from "../convex/functions";
import { SEED_PRODUCT_NAMES, seedMissingProducts } from "../convex/products/seed";
import schema from "../convex/schema";
import { CONSENT_VERSION, FORM_VERSION } from "../convex/semesterPlanning/rules";
import { resolveEventSemester } from "../convex/semesterPlanning/semesters/helper";
import { trackBackend } from "./backgroundWork";

const convexModules = {
	...import.meta.glob(["../convex/**/*.*s", "!../convex/**/*.test.ts"]),
	"../convex/emails.ts": () => import("./deliveredNothingEmails"),
};

export { DAY_MS as DAY_IN_MS, HOUR_MS as HOUR_IN_MS } from "@workspace/shared/time";

export type TestBackend = ReturnType<typeof convexTest<(typeof schema)["tables"]>>;

export type TestUser = { _id: Id<"users">; externalId: string };

export type EventOverrides = Partial<WithoutSystemFields<Doc<"events">>>;

// Resolve component modules before Workflow disables process during replay. Vitest's
// dynamic-import resolver needs process.platform, unlike Convex's module loader.
const workflowModules = Promise.all(
	[workflowTest.modules, workpoolTest.modules, batchWorkerTest.modules].map(async (modules) =>
		Object.fromEntries(
			await Promise.all(
				Object.entries(modules)
					.filter(([path]) => !path.endsWith(".test.ts") && !path.endsWith("convex.config.ts"))
					.map(async ([path, load]) => {
						const loaded = await load();
						return [path, () => Promise.resolve(loaded)];
					}),
			),
		),
	),
);

export function requireValue<T>(value: T | null | undefined, label = "the value"): T {
	if (value === null || value === undefined) throw new Error(`Expected ${label} to exist.`);
	return value;
}

export async function setup(options: { transactionLimits?: boolean } = {}) {
	const t = convexTest({ schema, modules: convexModules, ...options });
	trackBackend(t);
	rateLimiter.register(t);
	const [workflow, workpool, batchWorker] = await workflowModules;
	t.registerComponent("workflow", workflowTest.schema, workflow);
	t.registerComponent("workflow/workpool", workpoolTest.schema, workpool);
	t.registerComponent("workflow/workpool/batchWorker", batchWorkerTest.schema, batchWorker);
	resendTest.register(t, "feedbackResend");
	resendTest.register(t, "resend");

	const companyId = await t.run(async (ctx) => {
		const image = await ctx.storage.store(new Blob(["logo"]));
		const logo = await ctx.db.insert("companyLogos", { name: "logo", image });
		return ctx.db.insert("companies", {
			orgNumber: 123456789,
			name: "Testbedrift",
			description: "",
			mainSponsor: false,
			logo,
		});
	});

	return { t, companyId };
}

export async function insertUser(
	t: TestBackend,
	email: string,
	overrides: Partial<WithoutSystemFields<Doc<"users">>> = {},
): Promise<TestUser> {
	const fields = {
		email,
		firstName: "Test",
		lastName: "Testesen",
		image: "",
		externalId: email,
		locked: false,
		...overrides,
	};

	const userId = await t.run((ctx) => ctx.db.insert("users", fields));

	return { _id: userId, externalId: fields.externalId };
}

export async function insertStudent(
	t: TestBackend,
	userId: Id<"users">,
	overrides: Partial<WithoutSystemFields<Doc<"students">>> = {},
): Promise<Id<"students">> {
	return await t.run((ctx) =>
		ctx.db.insert("students", {
			userId,
			studyProgram: "Informatikk",
			year: 2,
			degree: "Bachelor" as const,
			...overrides,
		}),
	);
}

export async function insertPosition(
	t: TestBackend,
	name: string,
	overrides: Partial<WithoutSystemFields<Doc<"boardPositions">>> = {},
): Promise<Id<"boardPositions">> {
	return await t.run((ctx) => ctx.db.insert("boardPositions", { name, rank: 1, ...overrides }));
}

export async function insertInternal(
	t: TestBackend,
	userId: Id<"users">,
	position: string,
	overrides: Partial<WithoutSystemFields<Doc<"internals">>> = {},
): Promise<Id<"internals">> {
	const positionId =
		position === NO_POSITION
			? undefined
			: (overrides.positionId ?? (await insertPosition(t, position)));
	return await t.run((ctx) => ctx.db.insert("internals", { userId, positionId, ...overrides }));
}

export async function givePoints(
	t: TestBackend,
	studentId: Id<"students">,
	severity: number,
): Promise<Id<"points">> {
	return await t.run((ctx) =>
		ctx.db.insert("points", { studentId, severity, reason: "Testprikk" }),
	);
}

export async function grantRole(
	t: TestBackend,
	userId: Id<"users">,
	role: AccessRole,
): Promise<Id<"accessRights">> {
	return await t.run((ctx) => ctx.db.insert("accessRights", { userId, role }));
}

export async function insertMember(
	t: TestBackend,
	role: AccessRole,
	email: string,
	overrides?: Parameters<typeof insertUser>[2],
): Promise<TestUser> {
	const user = await insertUser(t, email, overrides);
	await grantRole(t, user._id, role);
	return user;
}

export async function insertAccount(
	t: TestBackend,
	userId: Id<"users">,
	workspaceEmail: string,
	overrides: Partial<WithoutSystemFields<Doc<"memberAccounts">>> = {},
): Promise<Id<"memberAccounts">> {
	return await t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			userId,
			workspaceEmail,
			firstName: "Test",
			lastName: "Testesen",
			stage: "active",
			google: "created",
			updatedAt: Date.now(),
			...overrides,
		}),
	);
}

export async function insertFoodItem(t: TestBackend, slug: FoodItem = "pizza") {
	return await t.run((ctx) => ensureBuiltInFoodItem(ctx, slug));
}

export async function insertEvent(
	t: TestBackend,
	companyId: Id<"companies">,
	overrides: EventOverrides = {},
): Promise<Id<"events">> {
	const eventStart = overrides.eventStart ?? Date.now() + 2 * DAY_MS;
	return await t.run(async (ctx) =>
		ctx.db.insert("events", {
			title: "Testarrangement",
			teaser: "",
			description: "",
			eventStart,
			semesterId: await resolveEventSemester(ctx, eventStart),
			registrationOpens: Date.now() - DAY_MS,
			participationLimit: 10,
			location: "Ole-Johan Dahls hus",
			language: "norsk",
			ageRestriction: "",
			externalEvent: false,
			externalUrl: "",
			hostingCompany: companyId,
			published: true,
			...overrides,
		}),
	);
}

export async function insertRegistration(
	t: TestBackend,
	eventId: Id<"events">,
	userId: Id<"users">,
	status: Doc<"registrations">["status"],
	registrationTime = Date.now(),
): Promise<Id<"registrations">> {
	return await t.run((ctx) =>
		ctx.db.insert("registrations", { eventId, userId, status, registrationTime }),
	);
}

export async function insertOrganizer(
	t: TestBackend,
	eventId: Id<"events">,
	userId: Id<"users">,
	role: Doc<"eventOrganizers">["role"] = "hovedansvarlig",
): Promise<Id<"eventOrganizers">> {
	return await t.run((ctx) => ctx.db.insert("eventOrganizers", { eventId, userId, role }));
}

export async function setupEventWithStatuses(overrides: EventOverrides = {}) {
	const { t, companyId } = await setup();
	const now = Date.now();
	const eventId = await insertEvent(t, companyId, overrides);

	const seated = await insertUser(t, "sitter@example.com");
	await insertRegistration(t, eventId, seated._id, "registered", now);
	const offered = await insertUser(t, "tilbudt@example.com");
	await insertRegistration(t, eventId, offered._id, "pending", now + 1);
	const waiting = await insertUser(t, "venter@example.com");
	await insertRegistration(t, eventId, waiting._id, "waitlist", now + 2);

	return { t, companyId, eventId, seated, offered, waiting };
}

export function runLive<Output>(
	t: TestBackend,
	read: (ctx: LiveMutationCtx) => Promise<Output>,
): Promise<Output> {
	return t.run((ctx) => read({ ...ctx, db: guardDatabaseWriter(ctx.db) }));
}

export async function endUndoWindow(t: TestBackend) {
	vi.advanceTimersByTime(UNDO_WINDOW_MS + 1000);
	await t.finishInProgressScheduledFunctions();
}

export async function loadRegistration(
	t: TestBackend,
	registrationId: Id<"registrations">,
): Promise<Doc<"registrations"> | null> {
	return await runLive(t, (ctx) => ctx.db.get(registrationId));
}

export async function getRegistrationStatus(
	t: TestBackend,
	registrationId: Id<"registrations">,
): Promise<Doc<"registrations">["status"] | null> {
	return (await loadRegistration(t, registrationId))?.status ?? null;
}

export async function loadEventRegistrations(
	t: TestBackend,
	eventId: Id<"events">,
): Promise<Doc<"registrations">[]> {
	return await runLive(t, (ctx) =>
		ctx.db
			.query("registrations")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.collect(),
	);
}

export async function listRegistrationLog(
	t: TestBackend,
	eventId: Id<"events">,
): Promise<Doc<"registrationLog">[]> {
	return await t.run((ctx) =>
		ctx.db
			.query("registrationLog")
			.withIndex("by_eventId_and_at", (q) => q.eq("eventId", eventId))
			.collect(),
	);
}

export async function countRegistrationsForEvent(
	t: TestBackend,
	eventId: Id<"events">,
): Promise<number> {
	return (await loadEventRegistrations(t, eventId)).length;
}

export async function listStatusEmails(
	t: TestBackend,
	eventId: Id<"events">,
	status: Doc<"registrations">["status"],
): Promise<string[]> {
	const emails = await runLive(t, async (ctx) => {
		const matching = await ctx.db
			.query("registrations")
			.withIndex("by_eventIdStatusAndRegistrationTime", (q) =>
				q.eq("eventId", eventId).eq("status", status),
			)
			.collect();

		return Promise.all(
			matching.map(async (registration) => {
				const user = await ctx.db.get(registration.userId);
				return user?.email ?? "ukjent";
			}),
		);
	});

	return emails.sort();
}

export async function listPoints(
	t: TestBackend,
	studentId: Id<"students">,
): Promise<Doc<"points">[]> {
	return await t.run((ctx) =>
		ctx.db
			.query("points")
			.withIndex("by_studentId_removedAt", (q) =>
				q.eq("studentId", studentId).eq("removedAt", undefined),
			)
			.collect(),
	);
}

export async function listRemovedPoints(
	t: TestBackend,
	studentId: Id<"students">,
): Promise<Doc<"points">[]> {
	const points = await t.run((ctx) =>
		ctx.db
			.query("points")
			.withIndex("by_studentId_removedAt", (q) => q.eq("studentId", studentId))
			.collect(),
	);
	return points.filter((point) => point.removedAt !== undefined);
}

export async function sumPoints(t: TestBackend, studentId: Id<"students">): Promise<number> {
	const points = await listPoints(t, studentId);
	return points.reduce((total, point) => total + point.severity, 0);
}

export async function listDelayedPointEmails(t: TestBackend) {
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	return listScheduledRecipients(t, "sendNewPointsEmail");
}

export async function listScheduledRecipients(
	t: TestBackend,
	emailFunctionName: string,
): Promise<string[]> {
	return await t.run(async (ctx) => {
		const scheduled = await ctx.db.system.query("_scheduled_functions").collect();
		return scheduled
			.filter((job) => job.name.endsWith(emailFunctionName))
			.map((job) => (job.args[0] as { participantEmail: string }).participantEmail);
	});
}

export function asUser(t: TestBackend, user: TestUser) {
	return t.withIdentity({ subject: user.externalId });
}

export async function setupAdminAndEditor() {
	const { t, companyId } = await setup();
	const admin = await insertMember(t, "admin", "admin@example.test");
	const editor = await insertMember(t, "editor", "editor@example.test");
	return { t, companyId, admin: asUser(t, admin), editor: asUser(t, editor) };
}

export async function getRefusalMessage(call: Promise<unknown>): Promise<string> {
	try {
		await call;
	} catch (error) {
		if (error instanceof ConvexError) return String(error.data);
		throw error;
	}

	throw new Error("Expected the call to be refused, but it resolved.");
}

const setRealTimeout = globalThis.setTimeout;

export async function skipDelays<T>(call: Promise<T>, stepMs = 100): Promise<T> {
	let isSettled = false;
	const settle = () => {
		isSettled = true;
	};
	call.then(settle, settle);
	while (!isSettled) {
		await new Promise((resolve) => setRealTimeout(resolve, 1));
		await vi.advanceTimersByTimeAsync(stepMs);
	}
	return await call;
}

export type SemesterOverrides = Partial<WithoutSystemFields<Doc<"semesters">>>;
export type ApplicationOverrides = Partial<WithoutSystemFields<Doc<"companyApplications">>>;

export async function insertSemester(
	t: TestBackend,
	overrides: SemesterOverrides = {},
): Promise<Id<"semesters">> {
	return await t.run((ctx) =>
		ctx.db.insert("semesters", {
			year: 2027,
			term: "spring",
			applicationDeadline: "2026-12-04",
			status: "open",
			...overrides,
		}),
	);
}

type SeedProductKey = keyof typeof SEED_PRODUCT_NAMES;

export async function getSeededProductId(ctx: MutationCtx, key: SeedProductKey) {
	await seedMissingProducts(ctx);
	const product = await ctx.db
		.query("products")
		.withIndex("by_name", (q) => q.eq("name", SEED_PRODUCT_NAMES[key]))
		.unique();
	if (!product) throw new Error(`Expected the seeded product ${key}.`);
	return product._id;
}

export async function getProductId(t: TestBackend, key: SeedProductKey) {
	return await t.run((ctx) => getSeededProductId(ctx, key));
}

export async function uploadLogo(t: TestBackend, contentType = "image/png") {
	return await t.run(async (ctx) => {
		const storageId = await ctx.storage.store(new Blob(["logo"]));
		// biome-ignore lint/suspicious/noExplicitAny: convex-test drops the upload content type, which Convex records on real uploads.
		await (ctx.db as any).patch(storageId, { contentType });
		return storageId;
	});
}

export const BILLING_ADDRESS = {
	address: "Storgata 12, 0155 Oslo",
	email: "faktura@fjordkode.no",
};

export async function insertApplication(
	t: TestBackend,
	semesterId: Id<"semesters">,
	overrides: ApplicationOverrides = {},
): Promise<Id<"companyApplications">> {
	return await t.run(async (ctx) =>
		ctx.db.insert("companyApplications", {
			semesterId,
			formVersion: FORM_VERSION,
			orgNumber: "924773189",
			registry: {
				name: "FJORDKODE AS",
				organizationForm: { code: "AS", description: "Aksjeselskap" },
				fetchedAt: Date.now(),
			},
			contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no", phone: "+4741234567" },
			productId: overrides.productId ?? (await getSeededProductId(ctx, "regularEvent")),
			minStudents: 25,
			maxStudents: 40,
			description: "Presentasjon og kodeoppgave.",
			availableDates: ["2027-02-09", "2027-02-16"],
			venue: "campus",
			wantsToUseEscape: "unsure",
			foodAndDrinks: true,
			foodPurchasedBy: "company",
			billing: overrides.billing ?? {
				addressId: await ctx.db.insert("billingAddresses", BILLING_ADDRESS),
				reference: "PO-2027-014",
			},
			targetDegrees: [],
			targetStudyPrograms: [],
			consent: { version: CONSENT_VERSION, consentedAt: Date.now() },
			status: "applied",
			...overrides,
		}),
	);
}

export async function insertPendingApplication(ctx: MutationCtx, semesterId: Id<"semesters">) {
	return await ctx.db.insert("pendingCompanyApplications", {
		semesterId,
		submissionId: "pending-abcdef",
		form: {
			orgNumber: "924773189",
			contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no", phone: "+4741234567" },
			productId: await getSeededProductId(ctx, "regularEvent"),
			minStudents: 25,
			maxStudents: 40,
			description: "Presentasjon og kodeoppgave.",
			availableDates: ["2027-02-09"],
			venue: "campus",
			wantsToUseEscape: "unsure",
			foodAndDrinks: false,
			foodPurchasedBy: "undecided",
			billing: { email: "faktura@fjordkode.no" },
			targetDegrees: [],
			targetStudyPrograms: [],
			consent: true,
		},
		registry: {
			name: "FJORDKODE AS",
			organizationForm: { code: "AS", description: "Aksjeselskap" },
			fetchedAt: Date.now(),
		},
		submittedAt: Date.now(),
	});
}

export async function loadApplication(t: TestBackend, applicationId: Id<"companyApplications">) {
	const application = await t.run((ctx) => ctx.db.get(applicationId));
	if (!application) throw new Error("Expected the application to exist.");
	return application;
}

export async function listActivity(t: TestBackend, applicationId: Id<"companyApplications">) {
	return await runLive(t, (ctx) =>
		ctx.db
			.query("companyApplicationActivity")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
			.collect(),
	);
}
