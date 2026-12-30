import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertInternalGroup } from "../../../test/admissions-fixtures";
import {
	asUser,
	grantRole,
	HOUR_IN_MS,
	insertInternal,
	insertPosition,
	insertUser,
	setup,
	type TestBackend,
	type TestUser,
} from "../../../test/fixtures";
import {
	configureGoogle,
	configureSlack,
	fakeDirectories,
	spyOnWelcomeEmails,
} from "../../../test/iamFakes";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const { auth, iam, semesterPlanning } = api;
const { contact, mutations, queries } = api.users.organization;
const NOW = "2027-02-01T12:00:00Z";
const TERM_END = "2028-01-15";

let t: TestBackend;
let leader: TestUser;
let admin: TestUser;
let member: TestUser;
let memberId: Id<"internals">;
let webId: Id<"internalGroups">;

beforeEach(async () => {
	vi.useFakeTimers({ now: new Date(NOW) });
	({ t } = await setup());
	leader = await insertUser(t, "leder@ifinavet.no", { firstName: "Ada", lastName: "Leder" });
	await grantRole(t, leader._id, "super-admin");
	admin = await insertUser(t, "admin@ifinavet.no");
	await grantRole(t, admin._id, "admin");
	member = await insertUser(t, "per@ifinavet.no", { firstName: "Per", lastName: "Hansen" });
	await grantRole(t, member._id, "internal");
	webId = await insertInternalGroup(t, "Web");
	memberId = await insertInternal(t, member._id, "Intern", { groupId: webId });
	await insertInternalGroup(t, "Bedrift");
	await insertPosition(t, "Webansvarlig");
	await configureGoogle();
	configureSlack();
	fakeDirectories();
	spyOnWelcomeEmails();
	vi.advanceTimersByTime(HOUR_IN_MS);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const loadContactHistory = async (
	caller = admin,
	id: Id<"internals"> | Id<"memberAccounts"> = memberId,
) => await asUser(t, caller).query(contact.history, { memberId: id });
const JOINED = ["joined", undefined, "true"];
const listContactChanges = async (caller = admin, id = memberId) => {
	const all = (await loadContactHistory(caller, id)).map(({ field, before, after }) => [
		field,
		before,
		after,
	]);
	expect(all.pop()).toEqual(JOINED);
	return all;
};
const setGroup = (group: string) =>
	asUser(t, leader).mutation(mutations.updateInternal, { id: memberId, group });
const takePosition = (
	overrides: { id?: Id<"internals">; userId?: Id<"users">; role?: "super-admin" } = {},
) =>
	asUser(t, leader).mutation(mutations.upsertBoardMember, {
		id: memberId,
		userId: member._id,
		position: "Webansvarlig",
		group: "Bedrift",
		role: "editor",
		...overrides,
	});

const APPOINTMENT_CHANGES = [
	["termEndsOn", undefined, TERM_END],
	["group", "Web", "Bedrift"],
	["position", "Intern", "Webansvarlig"],
	["role", "internal", "admin"],
];
const VACATED = [
	["termEndsOn", TERM_END, undefined],
	["group", "Bedrift", undefined],
	["position", "Webansvarlig", "Intern"],
];

describe("member history", () => {
	it("records a group change with its editor", async () => {
		await setGroup("Bedrift");
		await setGroup("");
		expect(await listContactChanges()).toEqual([
			["group", "Bedrift", undefined],
			["group", "Web", "Bedrift"],
		]);
		const editors = (await loadContactHistory()).map(({ changedBy }) => changedBy);
		expect(editors).toEqual(["Ada Leder", "Ada Leder", undefined]);
	});

	it("skips a save without a change", async () => {
		await setGroup("Web");
		await asUser(t, leader).mutation(auth.accessRights.upsertAccessRights, {
			userId: member._id,
			role: "internal",
		});
		expect(await listContactChanges()).toEqual([]);
	});

	it("records a new position", async () => {
		await takePosition();
		expect(await listContactChanges()).toEqual(APPOINTMENT_CHANGES);
	});

	it("keeps super-admin when it is chosen for a board member", async () => {
		await takePosition({ role: "super-admin" });
		expect((await listContactChanges()).at(-1)).toEqual(["role", "internal", "super-admin"]);
	});

	it("records a vacated position", async () => {
		await takePosition();
		await asUser(t, leader).mutation(mutations.vacatePosition, { id: memberId });
		expect(await listContactChanges()).toEqual([
			["role", "admin", "internal"],
			...VACATED,
			...APPOINTMENT_CHANGES,
		]);
	});

	it("records a transfer on both members", async () => {
		const successor = await insertUser(t, "kari@ifinavet.no");
		await grantRole(t, successor._id, "internal");
		const successorId = await insertInternal(t, successor._id, "Intern", { groupId: webId });
		await takePosition();
		await takePosition({ userId: successor._id });
		expect(await listContactChanges(admin, successorId)).toEqual(APPOINTMENT_CHANGES);
		expect(await listContactChanges()).toEqual([
			["role", "admin", "internal"],
			...VACATED,
			...APPOINTMENT_CHANGES,
		]);
	});

	it("marks an ended term as automatic", async () => {
		await takePosition();
		vi.setSystemTime(new Date(`${TERM_END}T12:00:00Z`));
		await t.mutation(internal.users.organization.mutations.vacateEndedTerms, {});
		const ended = (await loadContactHistory()).slice(0, 4);
		expect(ended.map(({ field }) => field)).toEqual(["role", "termEndsOn", "group", "position"]);
		expect(new Set(ended.map(({ changedBy }) => changedBy))).toEqual(new Set(["Automatisk"]));
	});

	it("records a role, planner access and a UiO address", async () => {
		await asUser(t, leader).mutation(auth.accessRights.upsertAccessRights, {
			userId: member._id,
			role: "admin",
		});
		await asUser(t, leader).mutation(semesterPlanning.access.setPlanners, {
			internalIds: [memberId],
		});
		await asUser(t, leader).mutation(semesterPlanning.access.setPlanners, { internalIds: [] });
		await asUser(t, leader).mutation(iam.mutations.addUioEmail, {
			internalId: memberId,
			uioEmail: "perha@uio.no",
		});
		expect(await listContactChanges()).toEqual([
			["uioEmail", undefined, "perha@uio.no"],
			["semesterPlanAccess", "true", undefined],
			["semesterPlanAccess", undefined, "true"],
			["role", "internal", "admin"],
		]);
	});

	it("keeps earlier changes when a member comes back", async () => {
		await setGroup("Bedrift");
		await asUser(t, admin).mutation(mutations.removeInternal, { id: memberId });
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		await asUser(t, admin).mutation(iam.mutations.startOnboarding, {
			firstName: "Per",
			lastName: "Hansen",
			uioEmail: "perha@uio.no",
			workspaceEmail: "per@ifinavet.no",
			group: "Web",
		});
		const members = await asUser(t, admin).query(queries.getAllInternals, {});
		const back = members.find(({ userId }) => userId === member._id);
		if (!back) throw new Error("Expected the member to be back.");
		const retainedChanges = (await loadContactHistory(admin, back._id)).map(({ field, after }) => [
			field,
			after,
		]);
		expect(retainedChanges).toEqual([
			["joined", "true"],
			["group", "Bedrift"],
		]);
	});

	it("starts with the invitation before the first sign-in", async () => {
		await asUser(t, leader).mutation(iam.mutations.startOnboarding, {
			firstName: "Kari",
			lastName: "Ny",
			uioEmail: "karin@uio.no",
			workspaceEmail: "kari.ny@ifinavet.no",
			group: "Web",
		});
		const [invited] = await asUser(t, admin).query(queries.getPendingMembers, {});
		if (!invited) throw new Error("Expected a pending member.");
		expect(await loadContactHistory(admin, invited._id)).toMatchObject([
			{ field: "joined", changedBy: "Ada Leder" },
		]);
	});

	it("reads changes stored without a new value", async () => {
		const older = { changedBy: admin._id, changedAt: Date.now() - 1 };
		await t.run((ctx) =>
			ctx.db.patch(memberId, {
				contact: { phone: "+4741234567" },
				contactHistory: [
					{ ...older, field: "phone" },
					{ ...older, field: "phone", before: "+4790000000" },
				],
			}),
		);
		await setGroup("Bedrift");
		await asUser(t, member).mutation(contact.save, { memberId, field: "phone", value: "" });
		expect(await listContactChanges()).toEqual([
			["phone", "+4741234567", undefined],
			["group", "Web", "Bedrift"],
			["phone", "+4790000000", "+4741234567"],
			["phone", undefined, "+4790000000"],
		]);
	});

	it("hides access details from the member", async () => {
		await takePosition();
		await asUser(t, leader).mutation(semesterPlanning.access.setPlanners, {
			internalIds: [memberId],
		});
		await asUser(t, leader).mutation(mutations.vacatePosition, { id: memberId });
		expect((await listContactChanges(member)).map(([field]) => field)).toEqual([
			"group",
			"position",
			"group",
			"position",
		]);
	});
});
