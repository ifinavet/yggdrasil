export const NO_POSITION = "Intern";

export function isBoardMember(member: { position: string }) {
	return member.position !== NO_POSITION;
}
