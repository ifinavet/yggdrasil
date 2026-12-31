import type { UserJSON } from "@clerk/backend";
import { normalizeEmail } from "@workspace/shared/iam";
import { ConvexError, type Validator, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { eraseConversations } from "../../assistant/conversations";
import { eraseReminders } from "../../assistant/reminders";
import { findUserByExternalId } from "../../auth/currentUser";
import { removeStraffepils } from "../../boardMeetings/straffepils";
import { purge, withDeleted } from "../../deletions/database";
import { logRegistrationChange, refreshTouched, type TouchedEvents } from "../../engagement/log";
import { fillOpenSeats } from "../../events/registrations/mutations";
import { removeNameFromFeedback } from "../../feedback/reports/names";
import { internalMutation, type MutationCtx } from "../../functions";
import { findUserAccount } from "../../iam/accounts";
import { activateOnSignIn } from "../../iam/lifecycle";
import { hashSha256 } from "../../lib/tokens";
import { eraseUserEmails } from "../../mail/erasure";
import { removeFavorites } from "../../pages/favorites";
import { removeSeenGuideSteps } from "../guides/mutations";
import { formatFullName } from "../names";
import { offboardRemovedMember } from "../organization/undo";

const ANONYMIZED_USER = {
	email: "",
	firstName: "Slettet",
	lastName: "bruker",
	image: "",
	locked: true,
	deleted: true,
};

async function isUserDeleted(ctx: MutationCtx, externalId: string): Promise<boolean> {
	const hash = await hashSha256(externalId);
	return (
		(await ctx.db
			.query("deletedClerkUsers")
			.withIndex("by_externalIdHash", (q) => q.eq("externalIdHash", hash))
			.unique()) !== null
	);
}

export const upsertFromClerk = internalMutation({
	args: { data: v.any() as Validator<UserJSON> },
	async handler(ctx, { data }) {
		if (await isUserDeleted(ctx, data.id)) return;

		const email = data.email_addresses.find(
			(emailAddress) => emailAddress.id === data.primary_email_address_id,
		)?.email_address;
		const userAttributes = {
			email: normalizeEmail(email ?? data.email_addresses[0]?.email_address ?? ""),
			firstName: data.first_name?.trim() ?? "",
			lastName: data.last_name?.trim() ?? "",
			image: data.image_url ?? "",
			externalId: data.id,
			locked: data.locked,
		};

		const user = await findUserByExternalId(ctx, data.id);
		const userId = user?._id ?? (await ctx.db.insert("users", userAttributes));
		if (user) {
			const { firstName, lastName } = formatFullName(userAttributes) ? userAttributes : user;
			await ctx.db.patch(user._id, { ...userAttributes, firstName, lastName });
		}

		const current = await ctx.db.get(userId);
		if (!current) return;
		await activateOnSignIn(ctx, current);
	},
});

export const createMissingUser = internalMutation({
	args: {
		externalId: v.string(),
		firstName: v.string(),
		lastName: v.string(),
		email: v.string(),
		image: v.string(),
	},
	handler: async (ctx, { externalId, firstName, lastName, email, image }) => {
		if (await isUserDeleted(ctx, externalId)) {
			throw new ConvexError("Denne brukeren er slettet.");
		}
		const user = await findUserByExternalId(ctx, externalId);

		if (!user) {
			console.warn(`User for externalId ${externalId} not found, creating...`);
			const id = await ctx.db.insert("users", {
				externalId,
				email: normalizeEmail(email),
				firstName,
				lastName,
				image,
				locked: false,
			});

			return id;
		}

		return user._id;
	},
});

async function revokeAccessRights(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
	const assignedRights = await withDeleted(ctx)
		.query("accessRights")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();

	await Promise.all(assignedRights.map((right) => purge(ctx, right._id)));
}

async function removeInternalPositions(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
	const positions = await withDeleted(ctx)
		.query("internals")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();

	await Promise.all(positions.map((position) => purge(ctx, position._id)));

	const groups = await ctx.db
		.query("internalGroups")
		.filter((q) => q.eq(q.field("leader"), userId))
		.collect();
	await Promise.all(groups.map((group) => ctx.db.patch(group._id, { leader: undefined })));
}

async function removeStudentProfiles(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
	const profiles = await ctx.db
		.query("students")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();

	for (const profile of profiles) {
		const points = await ctx.db
			.query("points")
			.withIndex("by_studentId_removedAt", (q) => q.eq("studentId", profile._id))
			.collect();

		await Promise.all(points.map((point) => purge(ctx, point._id)));
		const snapshots = await ctx.db
			.query("semesterStudentSnapshots")
			.withIndex("by_studentId", (q) => q.eq("studentId", profile._id))
			.collect();
		await Promise.all(snapshots.map((snapshot) => ctx.db.delete(snapshot._id)));
		await ctx.db.delete(profile._id);
	}
}

async function cleanRegistrations(ctx: MutationCtx, userId: Id<"users">): Promise<void> {
	const refillEvents = new Map<Id<"events">, Doc<"events">>();
	const touched: TouchedEvents = new Set();
	const registrations = await withDeleted(ctx)
		.query("registrations")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();
	for (const registration of registrations) {
		const event = await ctx.db.get(registration.eventId);
		const upcoming = event !== null && event.eventStart > Date.now();
		if (!event || upcoming || registration.deletedAt !== undefined) {
			await purge(ctx, registration._id);
			if (upcoming) refillEvents.set(event._id, event);
			if (upcoming && registration.deletedAt === undefined) {
				await logRegistrationChange(ctx, registration, "unregistered", undefined, touched);
			}
		} else {
			await ctx.db.patch(registration._id, { note: undefined });
		}
	}
	for (const event of refillEvents.values()) await fillOpenSeats(ctx, event, touched);
	await refreshTouched(ctx, touched);
}

export const anonymizeFormResponses = internalMutation({
	args: { externalIdHash: v.string(), cursor: v.union(v.string(), v.null()) },
	handler: async (ctx, { externalIdHash, cursor }): Promise<void> => {
		const responses = await ctx.db.query("formResponses").paginate({ cursor, numItems: 100 });
		for (const response of responses.page) {
			const { userId, ...data } = response.data;
			if (typeof userId === "string" && (await hashSha256(userId)) === externalIdHash) {
				await ctx.db.patch(response._id, { data });
			}
			if (
				"userId" in response &&
				response.userId !== undefined &&
				(await hashSha256(response.userId)) === externalIdHash
			) {
				await ctx.db.patch(response._id, { userId: undefined });
			}
		}
		if (!responses.isDone) {
			await ctx.scheduler.runAfter(0, internal.users.clerk.mutations.anonymizeFormResponses, {
				externalIdHash,
				cursor: responses.continueCursor,
			});
		}
	},
});

async function listOwnAddresses(ctx: MutationCtx, user: Doc<"users">) {
	const account = await findUserAccount(ctx, user._id, user.email);
	const accountEmails =
		account?.userId === user._id ? [account.workspaceEmail, account.uioEmail ?? ""] : [];
	return [user.email, ...accountEmails];
}

export const deleteFromClerk = internalMutation({
	args: { clerkUserId: v.string() },
	async handler(ctx, { clerkUserId }) {
		if (await isUserDeleted(ctx, clerkUserId)) return;
		const externalIdHash = await hashSha256(clerkUserId);
		await ctx.db.insert("deletedClerkUsers", { externalIdHash });
		await ctx.runMutation(internal.users.clerk.mutations.anonymizeFormResponses, {
			externalIdHash,
			cursor: null,
		});
		const user = await findUserByExternalId(ctx, clerkUserId);

		if (user === null) return;

		await removeNameFromFeedback(ctx, user);
		await eraseUserEmails(ctx, user, await listOwnAddresses(ctx, user));
		await offboardRemovedMember(ctx, user._id);
		await revokeAccessRights(ctx, user._id);
		await removeInternalPositions(ctx, user._id);
		await removeStudentProfiles(ctx, user._id);
		await removeSeenGuideSteps(ctx, user._id);
		await removeFavorites(ctx, user._id);
		await removeStraffepils(ctx, user._id);
		await eraseReminders(ctx, user._id);
		await eraseConversations(ctx, { userId: user._id, until: Date.now() });

		await ctx.db.patch(user._id, {
			...ANONYMIZED_USER,
			externalId: `deleted:${user._id}`,
		});
		await cleanRegistrations(ctx, user._id);
	},
});

export { createMissingUser as createIfNotExists };
