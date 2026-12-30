"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	ADMISSION_PERIOD_TIMES,
	closeCounts,
	isOfferUnanswered,
	isPrivateDraft,
} from "@workspace/shared/admissions";
import { formatSemesterName } from "@workspace/shared/semester/labels";
import {
	convertOsloDateTime,
	DATE_PATTERNS,
	formatOsloDate,
	getOsloDay,
	getTermPair,
	hasSemesterEnded,
	isSameSemester,
	type SemesterRef,
} from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { Fold } from "@workspace/ui/components/fold";
import {
	DateField,
	LabeledField,
	NumberField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { Switch } from "@workspace/ui/components/switch";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useReducer, useState } from "react";
import {
	buildRoomUrl,
	calculateMinimumDates,
	defaults,
	type Overview,
	watchInterviewStarts,
} from "../model";
import { ClosePeriodBox } from "./close-period-box";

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
	const board = useQuery(api.users.organization.queries.getBoard, {});
	const period = overview?.period;
	const semesters = listSemesterChoices(overview?.semester);
	const create = useMutation(api.admissions.mutations.createPeriod);
	const update = useMutation(api.admissions.board.updateSettings);
	const { error, run } = useAsyncAction();
	const discard = useMutation(api.admissions.board.discardDrafts);
	const [draftRevision, setDraftRevision] = useState(0);
	const [isClosing, setIsClosing] = useState(false);
	const form = useForm({
		defaultValues: buildFormValues(board, overview),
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
						const saved = buildFormValues(board, overview);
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
									applicationStartAt: convertOsloDateTime(value.applicationStart, value.opensAt),
								}),
								...((value.applicationEnd !== saved.applicationEnd ||
									value.closesAt !== saved.closesAt) && {
									applicationEndAt: convertOsloDateTime(value.applicationEnd, value.closesAt),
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
							applicationStartAt: convertOsloDateTime(value.applicationStart, value.opensAt),
							applicationEndAt: convertOsloDateTime(value.applicationEnd, value.closesAt),
							interviewStartAt: convertOsloDateTime(
								value.interviewStart,
								ADMISSION_PERIOD_TIMES.interviewDayStarts,
							),
							interviewEndAt: convertOsloDateTime(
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
		if (!open) setIsClosing(false);
	}, [open]);
	useEffect(() => {
		if (open) form.reset(buildFormValues(board, overview));
	}, [open, board, overview, form]);
	const [, refreshCounts] = useReducer((value) => value + 1, 0);
	const now = Date.now();
	const counts = closeCounts(overview?.candidates ?? [], overview?.interviews ?? [], now);
	useEffect(() => {
		if (isClosing && overview) return watchInterviewStarts(overview.interviews, refreshCounts, now);
	}, [isClosing, overview, now]);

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
					<form.Field key={key} name={key}>
						{(field) => (
							<NumberField field={field} label={label} id={key} min={min} max={max} required />
						)}
					</form.Field>
				))}
			</div>
			<form.Field name="room">
				{(field) => (
					<div className="grid gap-1.5">
						<TextField field={field} label="Standardrom" id="default-room" required />
						{field.state.value.trim() && (
							<a
								href={buildRoomUrl(field.state.value)}
								target="_blank"
								rel="noreferrer"
								className="w-fit text-sm text-muted-foreground underline-offset-4 hover:underline"
							>
								{buildRoomUrl(field.state.value).replace("https://", "")}
							</a>
						)}
					</div>
				)}
			</form.Field>
			<form.Field name="additionalRooms">
				{(field) => (
					<TextField
						field={field}
						id="additional-rooms"
						label="Ekstra rom"
						placeholder="Java, Ada"
					/>
				)}
			</form.Field>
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
							<LabeledField field={field} label="Semester">
								{(control) => (
									<OptionSelect
										{...control}
										value={formatSemesterName(field.state.value.term, field.state.value.year)}
										options={semesters.map(({ term, year }) => formatSemesterName(term, year))}
										onChange={(name) => {
											const semester = semesters.find(
												({ term, year }) => formatSemesterName(term, year) === name,
											);
											if (semester) field.handleChange(semester);
										}}
									/>
								)}
							</LabeledField>
						)}
					</form.Field>
					<form.Subscribe selector={(state) => state.values}>
						{(values) => {
							const firstDay = calculateMinimumDates(values, new Date());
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
											<form.Field key={key} name={key}>
												{(field) =>
													key === "opensAt" || key === "closesAt" ? (
														<TextField
															field={field}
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
														<DateField
															field={field}
															label={label}
															disabled={
																period &&
																(key === "applicationStart"
																	? period.applicationStartAt
																	: period.applicationEndAt) <= now
															}
															disabledDays={{ before: firstDay[key] }}
														/>
													)
												}
											</form.Field>
										))}
								</div>
							);
						}}
					</form.Subscribe>
					<form.Field name="interviewerIds">
						{(field) => (
							<LabeledField field={field} label="Intervjuere">
								{(control) => (
									<SearchSelect
										{...control}
										multiple
										items={board?.map((person) => ({ id: person.userId, label: person.fullName }))}
										value={field.state.value}
										onChange={(ids) => field.handleChange(ids as Id<"users">[])}
										placeholder="Velg intervjuere"
										searchPlaceholder="Søk etter intervjuer"
									/>
								)}
							</LabeledField>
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
					<div className="grid gap-3 pt-4">
						<div className="flex flex-wrap gap-3">
							{overview.interviews.some((row) =>
								isPrivateDraft(
									row,
									overview.jobs.some(
										(job) => job.kind === "publish" && job.interviewId === row._id,
									),
								),
							) && (
								<ConfirmButton
									align="start"
									trigger={
										<ActionButton
											hint="Les hva som skjer før du fjerner alle upubliserte utkast."
											type="button"
											variant="outline"
											onClick={() => setDraftRevision(period.revision)}
										>
											Fjern utkast
										</ActionButton>
									}
									title="Fjerne intervjuutkast?"
									description="Alle upubliserte intervjuutkast fjernes fra planen. Søknadene beholdes, og kandidatene får være med i neste forslag. Ingen e-post sendes."
									confirmLabel="Fjern utkast"
									confirmHint="Fjern private utkast. Publiserte intervjuer beholdes."
									destructive
									error={error}
									onConfirm={() =>
										run(
											() => discard({ periodId: period._id, expectedRevision: draftRevision }),
											() => onOpenChange(false),
											"Kunne ikke fjerne utkastene.",
										)
									}
								/>
							)}
							<ActionButton
								hint="Kontroller uavklarte saker før du bekrefter permanent sletting av søknadene."
								type="button"
								variant="destructive"
								aria-expanded={isClosing}
								onClick={() => setIsClosing(true)}
							>
								Avslutt opptaket
							</ActionButton>
						</div>
						{isClosing && (
							<ClosePeriodBox
								expectedReview={overview.closeReview}
								periodId={period._id}
								counts={counts}
								unanswered={overview.candidates.filter(isOfferUnanswered)}
								cancellations={overview.candidates.filter(
									({ interview }) =>
										interview?.publishedAt !== undefined && interview.startAt > now,
								)}
								onCancel={() => setIsClosing(false)}
								onPeriodClosed={() => {
									onOpenChange(false);
									onClosed?.();
								}}
							/>
						)}
					</div>
				)}
			</DialogContent>
		</Dialog>
	);
}

function listSemesterChoices(saved?: SemesterRef | null): SemesterRef[] {
	const choices = getTermPair(getOsloDay(Date.now()));
	return !saved || choices.some((choice) => isSameSemester(choice, saved))
		? choices
		: [{ year: saved.year, term: saved.term }, ...choices];
}

function getDefaultSemester(): SemesterRef {
	const now = Date.now();
	const [current, next] = getTermPair(getOsloDay(now));
	return hasSemesterEnded(current, now) ? next : current;
}

function buildFormValues(board: { userId: Id<"users"> }[] | undefined, overview?: Overview) {
	const period = overview?.period;
	return {
		semester: overview?.semester ?? getDefaultSemester(),
		applicationStart: period ? getOsloDay(period.applicationStartAt) : "",
		applicationEnd: period ? getOsloDay(period.applicationEndAt) : "",
		opensAt: period
			? formatOsloDate(period.applicationStartAt, DATE_PATTERNS.time)
			: ADMISSION_PERIOD_TIMES.applicationOpens,
		closesAt: period
			? formatOsloDate(period.applicationEndAt, DATE_PATTERNS.time)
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
		room: period?.room ?? defaults.room,
		additionalRooms: period?.additionalRooms?.join(", ") ?? "",
	};
}
