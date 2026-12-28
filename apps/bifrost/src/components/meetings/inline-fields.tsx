"use client";

import { formatSemesterDay } from "@workspace/shared/time";
import { Input } from "@workspace/ui/components/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { cn } from "@workspace/ui/lib/utils";
import { useState } from "react";
import type { BoardMember, Meeting } from "./meeting-overview";
import { useMeetingEdits } from "./use-meeting-edits";

const QUIET =
	"relative -mx-2 block h-8 border-transparent px-2 shadow-none hover:border-input focus-visible:border-ring dark:bg-transparent";

export function isEditable({ status }: Pick<Meeting, "status">) {
	return status !== "held" && status !== "cancelled";
}

function InlineError({ children }: Readonly<{ children: string }>) {
	return (
		children && (
			<p role="alert" className="text-sm text-destructive">
				{children}
			</p>
		)
	);
}

function InlineInput({
	value,
	label,
	type,
	className,
	onSave,
}: Readonly<{
	value: string;
	label: string;
	type?: "time";
	className: string;
	onSave: (value: string) => Promise<void>;
}>) {
	const [draft, setDraft] = useState(value);
	const { error, run, clearError } = useAsyncAction();

	return (
		<div className="min-w-0">
			<Input
				type={type}
				value={draft}
				aria-label={label}
				aria-invalid={error !== ""}
				className={cn(QUIET, className)}
				onChange={(event) => setDraft(event.target.value)}
				onBlur={() => {
					if (draft !== value) void run(() => onSave(draft));
				}}
				onKeyDown={(event) => {
					if (event.key === "Enter") event.currentTarget.blur();
					if (event.key !== "Escape") return;
					setDraft(value);
					clearError();
				}}
			/>
			<InlineError>{error}</InlineError>
		</div>
	);
}

type FieldProps = Readonly<{ meeting: Meeting }>;

const fieldLabel = (name: string, { date }: Meeting) =>
	`${name}, ${formatSemesterDay(date, "longNoYear")}`;

export function TimeField({ meeting }: FieldProps) {
	const { changePlan } = useMeetingEdits(meeting);
	const { time } = meeting;
	if (!isEditable(meeting)) return <span>{time}</span>;
	return (
		<InlineInput
			key={time}
			type="time"
			value={time}
			label={fieldLabel("Klokkeslett", meeting)}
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
			label={fieldLabel("Rom", meeting)}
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
	const { pending, error, run } = useAsyncAction();
	const { secretary, secretaryId } = meeting;
	if (!isEditable(meeting)) return <span>{secretary}</span>;
	const selected = board.find(({ userId }) => userId === secretaryId);

	return (
		<div className="min-w-0">
			<Select
				value={selected?.userId ?? ""}
				disabled={pending}
				onValueChange={(value) => {
					const member = board.find(({ userId }) => userId === value);
					if (member) void run(() => chooseSecretary(member));
				}}
			>
				<SelectTrigger
					size="sm"
					aria-label={fieldLabel("Referent", meeting)}
					className={cn(QUIET, "flex w-32 bg-transparent dark:hover:bg-transparent")}
				>
					<SelectValue placeholder={secretary ?? "Velg referent"} />
				</SelectTrigger>
				<SelectContent>
					{board.map(({ userId, name }) => (
						<SelectItem key={userId} value={userId}>
							{name}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<InlineError>{error}</InlineError>
		</div>
	);
}
