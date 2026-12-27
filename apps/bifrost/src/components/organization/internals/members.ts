import type { api } from "@workspace/backend/convex/api";
import {
	type ContactField,
	contactSchemas,
	formatPhone,
} from "@workspace/shared/organization/contact";
import type { MemberField } from "@workspace/shared/organization/history";
import { hasSearchWords, matchesSearch } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";
import type { FieldEditorProps } from "./field-editor";

type Queries = typeof api.users.organization.queries;

export type ActiveMember = FunctionReturnType<Queries["getAllInternals"]>[number];
export type PendingMember = FunctionReturnType<Queries["getPendingMembers"]>[number];
export type Member = ActiveMember | PendingMember;

export const CONTACT_LABELS: Record<ContactField, string> = {
	phone: "Telefon",
	birthDate: "Fødselsdato",
	privateEmail: "Privat e-post",
	cardNumber: "UiO-kortnummer",
};

export const CONTACT_INPUTS: Record<ContactField, FieldEditorProps["input"]> = {
	phone: { type: "tel", autoComplete: "off", placeholder: "412 34 567" },
	birthDate: { type: "date", autoComplete: "off" },
	privateEmail: { type: "email", autoComplete: "off", placeholder: "navn@eksempel.no" },
	cardNumber: { autoComplete: "off" },
};

export const MEMBER_LABELS: Record<MemberField, string> = {
	...CONTACT_LABELS,
	joined: "Lagt til i Bifrost",
	position: "Verv",
	group: "Gruppe",
	termEndsOn: "Verv til",
	positionEmail: "Verv-e-post",
	role: "Tilgangsrolle",
	uioEmail: "UiO-e-post",
	semesterPlanAccess: "Tilgang til semesterplanen",
};

export const BOARD_SECTION = "Styret";
export const NO_POSITION = "Intern";
export const PENDING_TEXT = "Har ikke logget inn ennå";
const NO_GROUP_SECTION = "Uten gruppe";
const UNRANKED = Number.POSITIVE_INFINITY;

export function contactIssue(field: ContactField, input: string) {
	return input.trim() ? contactSchemas[field].safeParse(input).error?.issues[0] : undefined;
}

export function isBoardMember(member: Pick<Member, "position">) {
	return member.position !== NO_POSITION;
}

export function memberTitle(member: Pick<Member, "position" | "group">) {
	return isBoardMember(member) ? member.position : member.group;
}

export function boardMemberFields(member: ActiveMember) {
	const { _id, userId, position, group, positionEmail, role } = member;
	return { id: _id, userId, position, group, positionEmail, role: role ?? "internal" };
}

export function filterMembers(members: readonly Member[], query: string) {
	if (!hasSearchWords(query)) return members;
	return members.filter((member) => {
		const { phone, privateEmail } = member.contact;
		const texts = [
			member.fullName,
			sectionName(member),
			memberTitle(member),
			member.group,
			member.email,
			member.uioEmail,
			privateEmail,
			phone,
			phone && formatPhone(phone),
		];
		return matchesSearch(
			texts.filter((text) => text !== undefined),
			query,
		);
	});
}

function rank(member: Member) {
	return (member.pending ? undefined : member.rank) ?? UNRANKED;
}

function sectionName(member: Member) {
	return isBoardMember(member) ? BOARD_SECTION : member.group.trim() || NO_GROUP_SECTION;
}

function sectionOrder(name: string) {
	if (name === BOARD_SECTION) return 0;
	return name === NO_GROUP_SECTION ? 2 : 1;
}

export function groupMembers(members: readonly Member[]) {
	const sections = new Map<string, Member[]>();
	for (const member of members) {
		const name = sectionName(member);
		sections.set(name, [...(sections.get(name) ?? []), member]);
	}
	return [...sections]
		.map(([name, people]) => ({
			name,
			members: [...people].sort(
				(a, b) =>
					Number(isBoardMember(b)) - Number(isBoardMember(a)) ||
					Math.sign(rank(a) - rank(b)) ||
					a.fullName.localeCompare(b.fullName, "nb"),
			),
		}))
		.sort(
			(a, b) => sectionOrder(a.name) - sectionOrder(b.name) || a.name.localeCompare(b.name, "nb"),
		);
}
