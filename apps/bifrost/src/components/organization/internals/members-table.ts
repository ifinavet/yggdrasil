import { formatPhone } from "@workspace/shared/organization/contact";
import { isBoardMember } from "@workspace/shared/organization/position";
import { formatDay } from "@workspace/shared/time";
import { groupMembers, type Member } from "./members";

const HEADINGS = [
	"Navn",
	"Linje",
	"TLF",
	"UiO-epost",
	"Privat epost",
	"Navet-epost",
	"Fødselsdato",
	"UiO kortnummer",
];
const NEEDS_TEXT_CELL = /^(?:[=+\-@]|0\d+$)/;

function formatCell(value: string | undefined) {
	const text = (value ?? "").replace(/\s+/g, " ").trim();
	return NEEDS_TEXT_CELL.test(text) ? `'${text}` : text;
}

function buildMemberCells({ fullName, studyProgram, uioEmail, email, contact }: Member) {
	const { phone, privateEmail, birthDate, cardNumber } = contact;
	return [
		fullName,
		studyProgram,
		phone && formatPhone(phone),
		uioEmail,
		privateEmail,
		email,
		birthDate && formatDay(birthDate, "numeric"),
		cardNumber,
	];
}

export function buildMembersTable(members: readonly Member[]) {
	const sections = groupMembers(members);
	const board = sections.filter((section) =>
		section.members.some((member) => isBoardMember(member)),
	);
	const groups = sections.filter((section) => !board.includes(section));
	const blocks = [
		...board.map((section) => [
			["", ...HEADINGS],
			...section.members.map((member) => [member.position, ...buildMemberCells(member)]),
		]),
		...groups.map((section, index) => [
			...(index === 0 ? [["Arbeidsgruppe", ...HEADINGS]] : []),
			...section.members.map((member) => [member.group, ...buildMemberCells(member)]),
		]),
	];
	return blocks
		.map((rows) => rows.map((row) => row.map(formatCell).join("\t")).join("\n"))
		.join("\n\n");
}
