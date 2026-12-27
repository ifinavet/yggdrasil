"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	ADMISSION_PERIOD_TIMES,
	closeCounts,
	isPrivateDraft,
	unansweredOffer,
} from "@workspace/shared/admissions";
import { semesterName } from "@workspace/shared/semester/labels";
import {
	currentAndNextTerm,
	formatOsloDate,
	hasSemesterEnded,
	isSameSemester,
	osloDateTimeToEpoch,
	osloToday,
	type SemesterRef,
} from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";

import { Checkbox } from "@workspace/ui/components/checkbox";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { DatePicker } from "@workspace/ui/components/date-picker";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { Fold } from "@workspace/ui/components/fold";
import { useAppForm } from "@workspace/ui/components/form";
import { SearchSelect } from "@workspace/ui/components/search-select";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { Switch } from "@workspace/ui/components/switch";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useReducer, useState } from "react";
import {
	defaults,
	firstSelectableDays,
	type Overview,
	roomUrl,
	watchInterviewStarts,
} from "../model";
import { CloseDialog } from "./close-dialog";

export function SettingsDialog({
	open,
	onOpenChange,
	overview,
	onSaved,
	onClosed,
}: Readonly<{
	open: boolean;
	onOpenChange: (open: boolean) => void;
	overview?: Overview;
	onSaved: () => void;
	onClosed?: () => void;
}>) {
	const board = useQuery(api.users.organization.queries.getTheBoard, {});
	const period = overview?.period;
	const semesters = semesterChoices(overview?.semester);
	const create = useMutation(api.admissions.mutations.createPeriod);
	const update = useMutation(api.admissions.board.updateSettings);
	const { error, run } = useAsyncAction();
	const discard = useMutation(api.admissions.board.discardDrafts);
	const [draftRevision, setDraftRevision] = useState<number>();
	const [closeOpen, setCloseOpen] = useState(false);
	const form = useAppForm({
		defaultValues: formValues(board, overview),
		onSubmit: ({ value }) =>
			run(
				async () => {
					const settings = {
						duration: value.duration,
						buffer: value.buffer,
						breakEvery: value.breakEvery,
						breakMinutes: value.breakMinutes,
						lunch: value.lunch,
						room: value.room.trim(),
						additionalRooms: value.additionalRooms
							.split(",")
							.map((room) => room.trim())
							.filter(Boolean),
					};
					if (period) {
						const saved = formValues(board, overview);
						await update({
							periodId: period._id,
							expectedRevision: period.revision,
							...(!isSameSemester(value.semester, saved.semester) && {
								semester: value.semester,
							}),
							settings: {
								...settings,
								...((value.applicationStart !== saved.applicationStart ||
									value.opensAt !== saved.opensAt) && {
									applicationStartAt: osloDateTimeToEpoch(value.applicationStart, value.opensAt),
								}),
								...((value.applicationEnd !== saved.applicationEnd ||
									value.closesAt !== saved.closesAt) && {
									applicationEndAt: osloDateTimeToEpoch(value.applicationEnd, value.closesAt),
								}),
							},
							interviewers: value.interviewerIds.map((userId) => ({
								userId,
								selectedCalendarIds:
									period.interviewers.find((person) => person.userId === userId)
										?.selectedCalendarIds ?? [],
							})),
						});
					} else {
						await create({
							...settings,
							semester: value.semester,
							applicationStartAt: osloDateTimeToEpoch(value.applicationStart, value.opensAt),
							applicationEndAt: osloDateTimeToEpoch(value.applicationEnd, value.closesAt),
							interviewStartAt: osloDateTimeToEpoch(
								value.interviewStart,
								ADMISSION_PERIOD_TIMES.interviewDayStarts,
							),
							interviewEndAt: osloDateTimeToEpoch(
								value.interviewEnd,
								ADMISSION_PERIOD_TIMES.interviewDayEnds,
							),
							hidden: !value.visible,
							interviewers: value.interviewerIds.map((userId) => ({
								userId,
								selectedCalendarIds: [],
							})),
						});
					}
					onSaved();
					onOpenChange(false);
				},
				undefined,
				"Kunne ikke lagre opptaket.",
			),
	});
	useEffect(() => {
		if (open) form.reset(formValues(board, overview));
	}, [open, board, overview, form]);
	const [, refreshCounts] = useReducer((value) => value + 1, 0);
	const now = Date.now();
	const counts = closeCounts(overview?.candidates ?? [], overview?.interviews ?? [], now);
	useEffect(() => {
		if (closeOpen && overview) return watchInterviewStarts(overview.interviews, refreshCounts, now);
	}, [closeOpen, overview, now]);

	const settingsFields = (
		<div className="grid gap-5">
			<div className="grid grid-cols-2 gap-5">
				{(
					[
						["duration", "Intervju (min)", 5, 120],
						["buffer", "Buffer (min)", 0, 60],
						["breakEvery", "Pause etter antall intervjuer", 1, 12],
						["breakMinutes", "Pause (min)", 0, 60],
					] as const
				).map(([key, label, min, max]) => (
					<form.AppField key={key} name={key}>
						{(field) => (
							<field.Input label={label} id={key} type="number" min={min} max={max} required />
						)}
					</form.AppField>
				))}
			</div>
			<form.AppField name="room">
				{(field) => (
					<div className="grid gap-1.5">
						<field.Input label="Standardrom" id="default-room" required />
						{field.state.value.trim() && (
							<a
								href={roomUrl(field.state.value)}
								target="_blank"
								rel="noreferrer"
								className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline"
							>
								{roomUrl(field.state.value).replace("https://", "")}
							</a>
						)}
					</div>
				)}
			</form.AppField>
			<form.AppField name="additionalRooms">
				{(field) => (
					<field.Input id="additional-rooms" label="Ekstra rom" placeholder="Java, Ada" />
				)}
			</form.AppField>
			<p className="text-sm text-muted-foreground">
				Skill rom med komma. Hvert samtidig intervju trenger to egne intervjuere. Rom må reserveres
				separat.
			</p>
			<form.Field name="lunch">
				{(field) => (
					<label htmlFor="admissions-lunch" className="flex items-center gap-3">
						<Checkbox
							id="admissions-lunch"
							checked={field.state.value}
							onCheckedChange={(checked) => field.handleChange(checked === true)}
						/>
						Lunsj 12:00–12:30
					</label>
				)}
			</form.Field>
		</div>
	);

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				closeLabel="Lukk"
				className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"
				aria-describedby={undefined}
			>
				<DialogHeader>
					<DialogTitle>{period ? "Opptaksinnstillinger" : "Start opptak"}</DialogTitle>
					<p className="text-sm text-muted-foreground">
						Nye intervjuer må legges minst 48 timer frem i tid. Bufferen gjelder intervjuerne.
					</p>
				</DialogHeader>
				<form
					className="grid gap-6"
					onSubmit={(event) => {
						event.preventDefault();
						void form.handleSubmit();
					}}
				>
					{error && (
						<p role="alert" className="text-destructive">
							{error}
						</p>
					)}
					<form.Field name="semester">
						{(field) => (
							<Field>
								<FieldLabel htmlFor="admission-semester">Semester</FieldLabel>
								<Select
									value={semesterName(field.state.value.term, field.state.value.year)}
									onValueChange={(name) => {
										const semester = semesters.find(
											({ term, year }) => semesterName(term, year) === name,
										);
										if (semester) field.handleChange(semester);
									}}
								>
									<SelectTrigger id="admission-semester" className="w-full">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										{semesters.map(({ term, year }) => (
											<SelectItem key={semesterName(term, year)} value={semesterName(term, year)}>
												{semesterName(term, year)}
											</SelectItem>
										))}
									</SelectContent>
								</Select>
							</Field>
						)}
					</form.Field>
					<form.Subscribe selector={(state) => state.values}>
						{(values) => {
							const firstDay = firstSelectableDays(values, new Date());
							return (
								<div className="grid grid-cols-2 gap-5">
									{(
										[
											["applicationStart", "Søknader åpner"],
											["applicationEnd", "Søknadsfrist"],
											["opensAt", "Åpner kl."],
											["closesAt", "Frist kl."],
											["interviewStart", "Første intervjudag"],
											["interviewEnd", "Siste intervjudag"],
										] as const
									)
										.filter(
											([key]) => !period || (key !== "interviewStart" && key !== "interviewEnd"),
										)
										.map(([key, label]) => (
											<form.AppField key={key} name={key}>
												{(field) =>
													key === "opensAt" || key === "closesAt" ? (
														<field.Input
															label={label}
															id={key}
															type="time"
															disabled={
																period &&
																(key === "opensAt"
																	? period.applicationStartAt
																	: period.applicationEndAt) <= now
															}
															required
														/>
													) : (
														<Field>
															<FieldLabel htmlFor={key}>{label}</FieldLabel>
															<DatePicker
																id={key}
																value={field.state.value}
																onChange={field.handleChange}
																disabled={
																	period &&
																	(key === "applicationStart"
																		? period.applicationStartAt
																		: period.applicationEndAt) <= now
																}
																disabledDays={{ before: firstDay[key] }}
															/>
														</Field>
													)
												}
											</form.AppField>
										))}
								</div>
							);
						}}
					</form.Subscribe>
					<form.Field name="interviewerIds">
						{(field) => (
							<Field>
								<FieldLabel id="interviewers-label">Intervjuere</FieldLabel>
								<SearchSelect
									multiple
									aria-labelledby="interviewers-label"
									items={board?.map((person) => ({ id: person.userId, label: person.fullName }))}
									value={field.state.value}
									onChange={(ids) => field.handleChange(ids as Id<"users">[])}
									placeholder="Velg intervjuere"
									searchPlaceholder="Søk etter intervjuer"
								/>
							</Field>
						)}
					</form.Field>
					{period ? (
						settingsFields
					) : (
						<>
							<form.Subscribe selector={(state) => state.values}>
								{(values) => (
									<Fold
										title={
											<>
												Oppsett{" "}
												<span className="font-normal text-muted-foreground">
													{values.duration} min, {values.buffer} min buffer, pause etter{" "}
													{values.breakEvery}, standardrom {values.room}
													{values.lunch ? ", lunsj" : ""}
												</span>
											</>
										}
									>
										<div className="p-4">{settingsFields}</div>
									</Fold>
								)}
							</form.Subscribe>
							<form.Field name="visible">
								{(field) => (
									<label
										htmlFor="admissions-visible"
										className="flex items-center gap-3 font-medium"
									>
										<Switch
											id="admissions-visible"
											checked={field.state.value}
											onCheckedChange={field.handleChange}
										/>
										Vis på ifinavet.no. Direkte lenke virker også når opptaket er skjult.
									</label>
								)}
							</form.Field>
						</>
					)}
					<form.Subscribe
						selector={(state) =>
							state.isSubmitting ||
							state.values.interviewerIds.length < 2 ||
							![
								state.values.applicationStart,
								state.values.applicationEnd,
								state.values.opensAt,
								state.values.closesAt,
								period || state.values.interviewStart,
								period || state.values.interviewEnd,
							].every(Boolean)
						}
					>
						{(disabled) => (
							<ActionButton
								hint={
									period
										? "Lagre endringene for dette opptaket."
										: "Opprett opptaket med valgte datoer og innstillinger."
								}
								type="submit"
								disabled={disabled}
							>
								{period ? "Lagre innstillinger" : "Start opptak"}
							</ActionButton>
						)}
					</form.Subscribe>
				</form>
				{period && (
					<div className="flex flex-wrap gap-3 pt-4">
						{overview.interviews.some((row) =>
							isPrivateDraft(
								row,
								overview.jobs.some((job) => job.kind === "publish" && job.interviewId === row._id),
							),
						) && (
							<ActionButton
								hint="Les hva som skjer før du fjerner alle upubliserte utkast."
								type="button"
								variant="outline"
								onClick={() => setDraftRevision(period.revision)}
							>
								Fjern utkast
							</ActionButton>
						)}
						<ConfirmDialog
							confirmHint="Fjern private utkast. Publiserte intervjuer beholdes."
							open={draftRevision !== undefined}
							onOpenChange={(next) => {
								if (!next) setDraftRevision(undefined);
							}}
							title="Fjerne intervjuutkast?"
							description="Alle upubliserte intervjuutkast fjernes fra planen. Søknadene beholdes, og kandidatene får være med i neste forslag. Ingen e-post sendes."
							confirmLabel="Fjern utkast"
							destructive
							error={error}
							onConfirm={() =>
								draftRevision === undefined
									? Promise.resolve(false)
									: run(
											() => discard({ periodId: period._id, expectedRevision: draftRevision }),
											() => onOpenChange(false),
											"Kunne ikke fjerne utkastene.",
										)
							}
						/>

						<ActionButton
							hint="Kontroller uavklarte saker før du bekrefter permanent sletting av søknadene."
							type="button"
							variant="destructive"
							onClick={() => setCloseOpen(true)}
						>
							Avslutt opptaket
						</ActionButton>
						<CloseDialog
							key={JSON.stringify([overview.closeReview, counts])}
							expectedReview={overview.closeReview}
							open={closeOpen}
							onOpenChange={setCloseOpen}
							periodId={period._id}
							counts={counts}
							unanswered={overview.candidates.filter(unansweredOffer)}
							cancellations={overview.candidates.filter(
								({ interview }) => interview?.publishedAt !== undefined && interview.startAt > now,
							)}
							onClosed={() => {
								onOpenChange(false);
								onClosed?.();
							}}
						/>
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}

function semesterChoices(saved?: SemesterRef | null): SemesterRef[] {
	const choices = currentAndNextTerm(osloToday(Date.now()));
	return !saved || choices.some((choice) => isSameSemester(choice, saved))
		? choices
		: [{ year: saved.year, term: saved.term }, ...choices];
}

function defaultSemester(): SemesterRef {
	const now = Date.now();
	const [current, next] = currentAndNextTerm(osloToday(now));
	return hasSemesterEnded(current, now) ? next : current;
}

function formValues(board: { userId: Id<"users"> }[] | undefined, overview?: Overview) {
	const period = overview?.period;
	return {
		semester: overview?.semester ?? defaultSemester(),
		applicationStart: period ? formatOsloDate(period.applicationStartAt, "yyyy-MM-dd") : "",
		applicationEnd: period ? formatOsloDate(period.applicationEndAt, "yyyy-MM-dd") : "",
		opensAt: period
			? formatOsloDate(period.applicationStartAt, "HH:mm")
			: ADMISSION_PERIOD_TIMES.applicationOpens,
		closesAt: period
			? formatOsloDate(period.applicationEndAt, "HH:mm")
			: ADMISSION_PERIOD_TIMES.applicationCloses,
		interviewStart: "",
		interviewEnd: "",
		visible: false,
		interviewerIds:
			period?.interviewers.map((person) => person.userId) ??
			board?.map((person) => person.userId) ??
			([] as Id<"users">[]),
		duration: period?.duration ?? defaults.duration,
		buffer: period?.buffer ?? defaults.buffer,
		breakEvery: period?.breakEvery ?? defaults.breakEvery,
		breakMinutes: period?.breakMinutes ?? defaults.breakMinutes,
		lunch: period?.lunch ?? defaults.lunch,
		room: period?.room ?? (defaults.room as string),
		additionalRooms: period?.additionalRooms?.join(", ") ?? "",
	};
}
