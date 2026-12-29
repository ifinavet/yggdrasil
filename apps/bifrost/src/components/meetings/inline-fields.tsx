"use client";

import { formatDay } from "@workspace/shared/time";
import { InlineInput, InlineSelect } from "@workspace/ui/components/inline-fields";
import type { BoardMember, Meeting } from "./meeting-overview";
import { useMeetingEdits } from "./use-meeting-edits";

export function isEditable({ status }: Pick<Meeting, "status">) {
	return status !== "held" && status !== "cancelled";
}

type FieldProps = Readonly<{ meeting: Meeting }>;

const formatFieldLabel = (name: string, { date }: Meeting) =>
	`${name}, ${formatDay(date, "longNoYear")}`;

export function TimeField({ meeting }: FieldProps) {
	const { changePlan } = useMeetingEdits(meeting);
	const { time } = meeting;
	if (!isEditable(meeting)) return <span>{time}</span>;
	return (
		<InlineInput
			key={time}
			type="time"
			value={time}
			label={formatFieldLabel("Klokkeslett", meeting)}
			className="w-18 tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
			onSave={(next) => changePlan({ time: next })}
		/>
	);
}

export function RoomField({ meeting }: FieldProps) {
	const { changePlan } = useMeetingEdits(meeting);
	const { room } = meeting;
	if (!isEditable(meeting)) return <span>{room}</span>;
	return (
		<InlineInput
			key={room}
			value={room}
			label={formatFieldLabel("Rom", meeting)}
			className="w-28 text-ellipsis"
			onSave={(next) => changePlan({ room: next })}
		/>
	);
}

export function SecretaryField({
	meeting,
	board,
}: FieldProps & Readonly<{ board: readonly BoardMember[] }>) {
	const { chooseSecretary } = useMeetingEdits(meeting);
	const { secretary, secretaryId } = meeting;
	if (!isEditable(meeting)) return <span>{secretary}</span>;
	const members = new Map(board.map((member) => [member.userId, member]));

	return (
		<InlineSelect
			value={secretaryId && members.has(secretaryId) ? secretaryId : ""}
			options={[...members.keys()]}
			optionLabel={(userId) => members.get(userId)?.name}
			placeholder={secretary ?? "Velg referent"}
			label={formatFieldLabel("Referent", meeting)}
			className="w-32"
			onSave={async (userId) => {
				const member = members.get(userId);
				if (member) await chooseSecretary(member);
			}}
		/>
	);
}
