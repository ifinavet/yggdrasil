"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	ADMISSION_CONSENT,
	ADMISSION_UNSURE_GROUP,
	type AvailabilityWindow,
	hasValidHours,
} from "@workspace/shared/admissions";
import type { DEGREE_TYPES } from "@workspace/shared/constants";
import { getMidgardUrl } from "@workspace/shared/constants/hugin-url";
import {
	DATE_PATTERNS,
	formatDay,
	formatOsloDate,
	getLocalDateMinute,
	listCalendarDays,
} from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { LabeledField, TextareaField } from "@workspace/ui/components/form-fields";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { Spinner } from "@workspace/ui/components/spinner";
import { StudentProfileFields } from "@workspace/ui/components/student-profile-fields";
import { Heading } from "@workspace/ui/components/title";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CalendarDays, Check, ShieldCheck, UserRound } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import type { InitialApplication, Period } from "./application";
import { AvailabilityFields } from "./availability-fields";

const applicationSchema = z.object({
	about: z.string().trim().min(10, "Skriv minst 10 tegn."),
	motivation: z.string().trim().min(10, "Skriv minst 10 tegn."),
	group: z.string().min(1, "Velg en arbeidsgruppe."),
});
type ApplicationValues = z.infer<typeof applicationSchema>;

export function ApplicationForm({
	period,
	initialApplication,
	profile,
}: Readonly<{
	period: Period;
	initialApplication: InitialApplication;
	profile: NonNullable<FunctionReturnType<typeof api.users.students.queries.getCurrent>>;
}>) {
	const groups = useQuery(api.admissions.queries.availableGroups, {});
	const updateProfile = useMutation(api.users.students.mutations.updateCurrent);
	const saveApplication = useMutation(api.admissions.mutations.saveApplication);
	const [revision, setRevision] = useState(initialApplication?.revision ?? 0);
	const [availability, setAvailability] = useState<AvailabilityWindow[]>(
		initialApplication?.availability ?? [],
	);
	const [studyProgram, setStudyProgram] = useState(profile.studyProgram);
	const [degree, setDegree] = useState<(typeof DEGREE_TYPES)[number]>(profile.degree);
	const [year, setYear] = useState(profile.year);
	const [isProfileConfirmed, setIsProfileConfirmed] = useState(false);
	const [isEditingProfile, setIsEditingProfile] = useState(false);
	const [hasConsent, setHasConsent] = useState(false);
	const { isPending: isBusy, error, run } = useAsyncAction();
	const [message, setMessage] = useState("");
	const [hasNoSuitableTimes, setHasNoSuitableTimes] = useState(
		initialApplication?.availability.length === 0,
	);
	const form = useForm({
		defaultValues: {
			about: initialApplication?.about ?? "",
			motivation: initialApplication?.motivation ?? "",
			group: initialApplication?.group ?? "",
		},
		validators: { onSubmit: applicationSchema },
		onSubmit: ({ value }) => persistApplication(value, true),
	});

	const dates = listInterviewDays(period.interviewStartAt, period.interviewEndAt, period.timezone);
	const canSaveTimes =
		hasNoSuitableTimes || (availability.length > 0 && hasValidHours(availability, period));
	function runWithMessage(action: () => Promise<void>, fallback: string) {
		setMessage("");
		return run(action, undefined, fallback);
	}

	async function persistApplication(value: ApplicationValues, send = false) {
		if (!isProfileConfirmed || isEditingProfile || !canSaveTimes || (send && !hasConsent)) return;
		await runWithMessage(
			async () => {
				const saved = await saveApplication({
					periodId: period._id,
					expectedRevision: revision,
					submit: send,
					consent: hasConsent,
					consentVersion: ADMISSION_CONSENT.version,
					...value,
					group: value.group as Id<"internalGroups"> | typeof ADMISSION_UNSURE_GROUP,
					availability: hasNoSuitableTimes ? [] : availability,
				});
				setRevision(saved.revision);
				setMessage(send ? "Søknaden din er sendt." : "Utkastet er lagret.");
			},
			send ? "Søknaden kunne ikke sendes. Prøv igjen." : "Utkastet kunne ikke lagres. Prøv igjen.",
		);
	}

	async function saveStudentProfile() {
		await runWithMessage(async () => {
			await updateProfile({ studyProgram, degree, year });
			setIsProfileConfirmed(true);
			setIsEditingProfile(false);
			setMessage("Studentprofilen er oppdatert.");
		}, "Studentprofilen kunne ikke oppdateres. Prøv igjen.");
	}

	return (
		<div className="mx-auto max-w-2xl py-10 text-left">
			<Heading as="h1" size="3xl">
				Bli med i Navet
			</Heading>
			<p className="mt-3 max-w-prose text-base leading-relaxed">
				Så hyggelig at du vil bli med! Skriv med dine egne ord. Det trenger ikke være en formell
				søknad.
			</p>
			<div className="mt-4 flex flex-wrap items-center gap-5 text-sm">
				<span className="inline-flex items-center gap-2">
					<CalendarDays size={16} />
					Søk innen {formatOsloDate(period.applicationEndAt, DATE_PATTERNS.shortDateWithYear)}
				</span>
				<span className="inline-flex items-center gap-2">
					<UserRound size={16} />
					{profile.firstName} {profile.lastName}
				</span>
			</div>
			<form
				className="mt-10 flex flex-col gap-8"
				onSubmit={(event) => {
					event.preventDefault();
					void form.handleSubmit();
				}}
			>
				<section className="rounded-xl bg-muted p-5" aria-label="Studieopplysninger">
					<p className="mb-3 text-sm">Vi har registrert dette på deg:</p>
					<p className="font-medium">
						{profile.studyProgram}
						<span className="mt-1 block text-sm">{profile.year}. år</span>
					</p>
					{isEditingProfile ? (
						<div className="mt-5 flex flex-col gap-4">
							<StudentProfileFields
								studyProgram={{ state: { value: studyProgram }, handleChange: setStudyProgram }}
								degree={{ state: { value: degree }, handleChange: setDegree }}
								year={{ state: { value: year }, handleChange: setYear }}
							/>
							<ActionButton
								hint="Lagre studieopplysningene i profilen og bruk dem i søknaden."
								type="button"
								disabled={isBusy || !studyProgram}
								className="self-start"
								onClick={() => void saveStudentProfile()}
							>
								Lagre og bekreft
							</ActionButton>
						</div>
					) : (
						<div className="mt-4 flex flex-wrap items-center gap-3">
							{isProfileConfirmed ? (
								<output className="inline-flex items-center gap-2 text-sm">
									<Check size={16} />
									Bekreftet
								</output>
							) : (
								<>
									<span className="text-sm">Stemmer dette?</span>
									<ActionButton
										hint="Bekreft at studieopplysningene stemmer."
										type="button"
										size="sm"
										onClick={() => setIsProfileConfirmed(true)}
									>
										Ja
									</ActionButton>
								</>
							)}
							<ActionButton
								hint="Rett studieopplysningene før du søker."
								type="button"
								variant="outline"
								size="sm"
								onClick={() => {
									setIsEditingProfile(true);
									setIsProfileConfirmed(false);
								}}
							>
								{isProfileConfirmed ? "Endre" : "Nei, endre"}
							</ActionButton>
						</div>
					)}
				</section>
				{(
					[
						[
							"about",
							"Fortell litt om deg selv",
							"Hvem er du utenom studiene? Fortell gjerne hva du liker å gjøre på fritiden, eller om erfaringer du vil dele.",
						],
						[
							"motivation",
							"Hvorfor vil du bli med i Navet?",
							"Hva frister med Navet? Vi vil gjerne høre hva du har lyst til å bidra med eller lære.",
						],
					] as const
				).map(([name, label, hint]) => (
					<form.Field key={name} name={name}>
						{(field) => (
							<TextareaField
								field={field}
								label={label}
								description={hint}
								inputSize="lg"
								required
								minLength={10}
								maxLength={3000}
								rows={4}
							/>
						)}
					</form.Field>
				))}

				<form.Field name="group">
					{(field) => (
						<LabeledField
							field={field}
							label="Hvilken arbeidsgruppe vil du være med i?"
							description={
								<>
									<a
										href={`${getMidgardUrl()}/organization`}
										target="_blank"
										rel="noopener noreferrer"
										className="text-primary underline underline-offset-4"
									>
										Les om arbeidsgruppene <span className="sr-only">(åpnes i ny fane)</span>
									</a>{" "}
									Usikker? Det går helt fint, vi kan finne ut av det sammen på intervjuet.
								</>
							}
						>
							{(control) => (
								<SearchSelect
									{...control}
									className="w-full"
									disabled={groups === undefined}
									value={field.state.value}
									onChange={(value) => field.handleChange(value ?? "")}
									placeholder="Velg arbeidsgruppe"
									searchPlaceholder="Søk etter arbeidsgruppe"
									items={
										groups && [
											...groups.map(({ _id, name }) => ({ id: _id, label: name })),
											{ id: ADMISSION_UNSURE_GROUP, label: "Usikker ennå" },
										]
									}
								/>
							)}
						</LabeledField>
					)}
				</form.Field>
				<section>
					<Heading size="lg">Når kan du komme på intervju?</Heading>
					<p className="mt-2 mb-4 max-w-prose text-sm text-muted-foreground">
						Velg dagene du kan, og juster klokkeslettene for hver dag. Har du en forelesning midt på
						dagen? Legg til ett tidsrom før og ett etter. Tidene gjelder norsk tid.
					</p>
					<AvailabilityFields
						dates={dates}
						hours={period}
						windows={hasNoSuitableTimes ? [] : availability}
						onChange={(times) => {
							setAvailability(times);
							setHasNoSuitableTimes(false);
						}}
					/>
					<output className="mt-3 block text-sm text-muted-foreground">
						{hasNoSuitableTimes ? "Ingen tider valgt" : `${availability.length} tidsrom valgt`}
					</output>
					<label htmlFor="no-suitable-times" className="mt-3 flex items-start gap-3 text-sm">
						<Checkbox
							id="no-suitable-times"
							checked={hasNoSuitableTimes}
							onCheckedChange={(checked) => setHasNoSuitableTimes(checked === true)}
						/>
						<span>Ingen av tidene passer</span>
					</label>
				</section>
				<section className="rounded-xl bg-muted p-5">
					<h2 className="mb-3 flex items-center gap-2 font-semibold">
						<ShieldCheck size={18} />
						{ADMISSION_CONSENT.title}
					</h2>
					<p className="max-w-prose text-sm leading-relaxed">{ADMISSION_CONSENT.confidentiality}</p>
					<p className="mt-2 max-w-prose text-sm leading-relaxed">
						{ADMISSION_CONSENT.description(
							formatOsloDate(period.retentionAt, DATE_PATTERNS.longDate),
						)}
					</p>
					<label
						htmlFor="admission-consent"
						className="mt-5 flex items-start gap-3 text-sm font-medium"
					>
						<Checkbox
							id="admission-consent"
							checked={hasConsent}
							onCheckedChange={(checked) => setHasConsent(checked === true)}
						/>
						<span>{ADMISSION_CONSENT.label}</span>
					</label>
				</section>
				<form.Subscribe selector={(state) => state.values}>
					{(values) => {
						const hasValidAnswers = applicationSchema.safeParse(values).success;
						const canSave =
							hasValidAnswers && canSaveTimes && isProfileConfirmed && !isEditingProfile;
						const canSubmit = canSave && hasConsent;
						return (
							<div className="flex flex-wrap items-center gap-3">
								<ActionButton
									hint="Lagre for å fortsette senere. Søknaden sendes ikke inn."
									type="button"
									variant="outline"
									disabled={isBusy || !canSave}
									onClick={() => void persistApplication(values)}
								>
									{isBusy ? <Spinner aria-hidden /> : null}Lagre utkast
								</ActionButton>
								<ActionButton
									hint="Send søknaden til styret i Navet."
									type="submit"
									size="lg"
									disabled={isBusy || !canSubmit}
								>
									{isBusy ? <Spinner aria-hidden /> : null}Send søknad
								</ActionButton>
							</div>
						);
					}}
				</form.Subscribe>
				{(error || message) && <output className="text-sm">{error || message}</output>}
			</form>
		</div>
	);
}

function listInterviewDays(startAt: number, endAt: number, timeZone: string) {
	const first = getLocalDateMinute(startAt, timeZone).day;
	const last = getLocalDateMinute(endAt, timeZone).day;
	return listCalendarDays(first, last, timeZone).map((day) => ({
		day,
		label: formatDay(day, "dayMonthShort"),
	}));
}
