"use client";
import { awaitingInterview } from "@workspace/shared/admissions";
import { localWindow, OSLO_TIME_ZONE } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { format, parseISO } from "date-fns";
import {
	AlertTriangle,
	CalendarDays,
	Check,
	ChevronLeft,
	ChevronRight,
	Coffee,
	MapPin,
	WandSparkles,
} from "lucide-react";
import { useState } from "react";
import { GuideHint } from "../guide/guide";
import {
	type Candidate,
	clock,
	dateLabel,
	type Interview,
	type Interviewer,
	type Settings,
} from "../model";
import { UnmatchedCandidates } from "./unmatched-candidates";
export function InterviewCalendar({
	candidates,
	interviews,
	settings,
	approved,
	publication,
	onApprove,
	onOpenCandidate,
	onOpenCalendars,
	onAssignRoom,
	onGenerateSchedule,
	days,
	team,
}: Readonly<{
	candidates: Candidate[];
	interviews: Interview[];
	settings: Settings | null;
	approved: boolean;
	publication?: ReadonlyMap<string, string>;
	onApprove: () => void;
	days: string[];
	team: Interviewer[];
	onOpenCandidate: (id: string) => void;
	onOpenCalendars: () => void;
	onAssignRoom: (ids: string[], room: string) => boolean | Promise<boolean>;
	onGenerateSchedule: () => void;
}>) {
	const [week, setWeek] = useState(0);
	const [day, setDay] = useState<string | null>(null);
	const [selectingRooms, setSelectingRooms] = useState(false);
	const [roomSelection, setRoomSelection] = useState<string[]>([]);
	const [bulkRoom, setBulkRoom] = useState("");
	const weeks = new Map<string, string[]>();
	for (const date of days) {
		const key = format(parseISO(date), "RRRR-II");
		weeks.set(key, [...(weeks.get(key) ?? []), date]);
	}
	const calendarWeeks = [...weeks.values()];
	const currentWeek = calendarWeeks[week] ?? [];
	const unmatched = candidates.filter(
		(candidate) => !candidate.interview && awaitingInterview(candidate),
	);
	const cancelled = unmatched.filter(
		(candidate) => candidate.interviewStatus === "cancelled",
	).length;
	const notifications = interviews.filter(
		(row) =>
			row.publishedAt && roomSelection.includes(row.applicationId) && row.room !== bulkRoom.trim(),
	).length;
	const visibleDays = day ? [day] : currentWeek;
	const timezone = settings?.timezone ?? OSLO_TIME_ZONE;
	const selectCandidate = (id: string) => {
		if (!selectingRooms) {
			onOpenCandidate(id);
			return;
		}
		setRoomSelection((ids) =>
			ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id],
		);
	};

	return (
		<>
			<div className="admissions-toolbar flex flex-wrap items-center justify-between gap-4">
				<div className="admissions-actions flex flex-wrap items-center gap-3">
					<ActionButton
						hint="Se forrige intervjuuke."
						variant="outline"
						size="icon"
						aria-label="Forrige uke"
						disabled={week === 0}
						onClick={() => {
							setWeek((current) => Math.max(0, current - 1));
							setDay(null);
						}}
					>
						<ChevronLeft />
					</ActionButton>
					<strong>
						{currentWeek.length > 0 &&
							`${dateLabel(currentWeek[0] ?? "")}–${dateLabel(currentWeek.at(-1) ?? "")}`}
					</strong>
					<ActionButton
						hint="Se neste intervjuuke."
						variant="outline"
						size="icon"
						aria-label="Neste uke"
						disabled={week + 1 >= calendarWeeks.length}
						onClick={() => {
							setWeek((current) => current + 1);
							setDay(null);
						}}
					>
						<ChevronRight />
					</ActionButton>
					<ActionButton
						hint="Vis alle intervjudagene i uken."
						variant={day ? "outline" : "secondary"}
						onClick={() => setDay(null)}
					>
						Uke
					</ActionButton>
					<ActionButton
						hint="Vis bare første intervjudag i uken."
						variant={day ? "secondary" : "outline"}
						disabled={!currentWeek.length}
						onClick={() => setDay(currentWeek[0] ?? null)}
					>
						Dag
					</ActionButton>
				</div>
				<div className="admissions-actions flex flex-wrap items-center gap-3">
					<ActionButton
						hint={
							selectingRooms
								? "Avslutt uten å endre rom."
								: "Velg intervjuer i kalenderen for å endre rom."
						}
						variant={selectingRooms ? "secondary" : "outline"}
						disabled={!settings}
						onClick={() => {
							setSelectingRooms(!selectingRooms);
							setRoomSelection([]);
						}}
					>
						<MapPin />
						{selectingRooms ? "Avslutt romvalg" : "Sett rom"}
					</ActionButton>
					<GuideHint step="calendars">
						<ActionButton
							hint="Velg hvilke kalendere som skal brukes for hver intervjuer."
							variant="outline"
							disabled={!settings}
							onClick={() => onOpenCalendars()}
						>
							<CalendarDays />
							Kalendere
						</ActionButton>
					</GuideHint>
					<GuideHint step="generate">
						<ActionButton
							hint="Lag et utkast med ledige tider. Ingen invitasjoner sendes."
							variant="outline"
							disabled={!settings}
							onClick={onGenerateSchedule}
						>
							<WandSparkles />
							Finn tider
						</ActionButton>
					</GuideHint>
					<GuideHint step="approve">
						<ActionButton
							hint={
								approved
									? "Alle utkast er godkjent. Se status for utsending på hvert intervju."
									: "Se gjennom invitasjonene før du sender dem og oppdaterer kalenderne."
							}
							disabled={approved || interviews.length === 0}
							onClick={onApprove}
						>
							<Check />
							{approved ? "Godkjent forslag" : "Godkjenn forslag"}
						</ActionButton>
					</GuideHint>
				</div>
			</div>
			{selectingRooms && (
				<form
					className="admissions-toolbar flex flex-wrap items-center justify-between gap-4"
					onSubmit={async (event) => {
						event.preventDefault();
						if (!bulkRoom.trim() || !roomSelection.length) return;
						const saved = await onAssignRoom(roomSelection, bulkRoom);
						if (saved === false) return;
						setRoomSelection([]);
						setSelectingRooms(false);
					}}
				>
					<div className="admissions-actions flex flex-wrap items-center gap-3">
						<ActionButton
							hint="Merk alle intervjuer som vises i kalenderen."
							type="button"
							variant="outline"
							onClick={() =>
								setRoomSelection(
									interviews
										.filter((i) => visibleDays.includes(localWindow(i.startAt, 0, timezone).day))
										.map((i) => i.applicationId),
								)
							}
						>
							Velg alle i {day ? "dagen" : "uken"}
						</ActionButton>
						<ActionButton
							hint="Fjern alle avmerkinger. Rommene beholdes."
							type="button"
							variant="ghost"
							onClick={() => setRoomSelection([])}
						>
							Fjern valg
						</ActionButton>
						<span>{roomSelection.length} valgt</span>
						{notifications > 0 && bulkRoom.trim() && (
							<span>{notifications} får e-post om nytt rom.</span>
						)}
					</div>
					<div className="admissions-actions flex flex-wrap items-center gap-3">
						<Label htmlFor="bulk-interview-room">Rom</Label>
						<Input
							id="bulk-interview-room"
							className="w-40"
							value={bulkRoom}
							onChange={(event) => setBulkRoom(event.target.value)}
							required
						/>
						<ActionButton
							hint="Oppdater rom for valgte intervjuer. E-post til varslede søkere vises først."
							type="submit"
							disabled={!roomSelection.length || !bulkRoom.trim()}
						>
							Bruk på valgte
						</ActionButton>
					</div>
				</form>
			)}
			{unmatched.length > 0 && (
				<div className="admissions-attention flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
					<AlertTriangle size={18} />
					<strong>
						{unmatched.length - cancelled} trenger en tid{cancelled > 0 && `, ${cancelled} avlyst`}
					</strong>
					{settings && (
						<UnmatchedCandidates
							candidates={unmatched}
							settings={settings}
							team={team}
							onOpenCandidate={onOpenCandidate}
						/>
					)}
				</div>
			)}
			<div
				className="admissions-calendar grid min-w-0 items-start gap-3 overflow-x-auto pb-3"
				style={{
					gridTemplateColumns: `repeat(${Math.max(visibleDays.length, 1)}, minmax(${day ? "280" : "175"}px, 1fr))`,
				}}
			>
				{visibleDays.map((date) => {
					const dayInterviews = interviews
						.filter((i) => localWindow(i.startAt, 0, timezone).day === date)
						.sort((a, b) => a.startAt - b.startAt);
					return (
						<div key={date} className="admissions-day bg-muted min-w-0 overflow-hidden rounded-xl">
							<ActionButton
								unstyled
								hint={day ? "Gå tilbake til ukevisning." : "Vis bare denne dagen."}
								type="button"
								className="admissions-day-title focus-visible:outline-ring flex w-full cursor-pointer items-center justify-between gap-2 p-3.5 text-sm font-semibold capitalize focus-visible:outline-2"
								onClick={() => setDay(day ? null : date)}
							>
								{dateLabel(date)}
							</ActionButton>
							<div className="admissions-day-content flex flex-col gap-2 px-2 pb-3">
								{dayInterviews.map((i) => {
									const c = candidates.find((c) => c._id === i.applicationId);
									if (!c) return null;
									const slot = localWindow(i.startAt, (i.endAt - i.startAt) / 60_000, timezone);
									return (
										<ActionButton
											unstyled
											hint={
												selectingRooms
													? "Merk eller fjern intervjuet fra romvalget."
													: "Åpne kandidaten for å se eller endre intervjuet."
											}
											type="button"
											className="admissions-interview bg-background hover:border-primary focus-visible:outline-ring aria-pressed:border-primary aria-pressed:bg-accent [&>span]:text-muted-foreground [&_time]:text-muted-foreground flex w-full min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border p-3 text-left wrap-anywhere focus-visible:outline-2 [&_strong]:text-sm [&_time]:text-xs [&_time]:tabular-nums [&>span]:text-xs [&>span]:leading-relaxed"
											style={{ order: slot.start }}
											key={i.applicationId}
											aria-pressed={selectingRooms ? roomSelection.includes(c._id) : undefined}
											onClick={() => selectCandidate(c._id)}
										>
											<time>
												{clock(slot.start)}–{clock(slot.end)}
											</time>
											<strong className="wrap-anywhere">{c.name}</strong>
											<span>{publication?.get(i._id)}</span>
											<span>{c.program}</span>
											<span className="inline-flex items-center gap-1">
												<MapPin size={13} />
												{i.room}
											</span>
											<div className="admissions-interview-footer mt-1 flex items-center justify-between gap-2 text-xs">
												<span>{c.year}. år</span>
												<div className="admissions-avatars flex gap-1">
													<InterviewerAvatars ids={i.interviewerIds} team={team} />
												</div>
											</div>
										</ActionButton>
									);
								})}
								{settings?.lunch && (
									<div
										className="admissions-break text-muted-foreground flex items-center justify-center gap-1.5 px-1 py-3 text-xs"
										style={{ order: 720 }}
									>
										<Coffee size={14} />
										12:00–12:30 Lunsj
									</div>
								)}
								{dayInterviews.length === 0 && (
									<p className="admissions-muted text-muted-foreground p-5 text-center text-sm">
										Ingen intervjuer
									</p>
								)}
							</div>
						</div>
					);
				})}
			</div>
		</>
	);
}

function InterviewerAvatars({ ids, team }: Readonly<{ ids: string[]; team: Interviewer[] }>) {
	return ids.map((id) => {
		const person = team.find((member) => member.id === id);
		if (!person) return null;
		return (
			<Avatar key={id} title={person.name} className="size-9">
				<AvatarImage src={person.image} alt={person.name} className="object-cover" />
				<AvatarFallback>
					{person.name
						.split(" ")
						.map((part) => part[0])
						.join("")}
				</AvatarFallback>
			</Avatar>
		);
	});
}
