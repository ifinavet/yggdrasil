"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import {
	DEFAULT_MEETING_ROOM,
	DEFAULT_MEETING_TIME,
	formatMeetingLines,
	MEETING_INTERVALS,
	meetingSettingsSchema,
	NOTICE_DAYS,
	type MeetingSettings as Values,
} from "@workspace/shared/board-meetings";
import { formatDay, isIsoDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field";
import {
	DateField,
	type FormField,
	LabeledField,
	SelectField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { FormSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { Heading } from "@workspace/ui/components/title";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type Member = FunctionReturnType<typeof api.boardMeetings.settings.secretaries>[number];
type Options = FunctionReturnType<typeof api.boardMeetings.actions.listOptions>;
type LinkedItem = Values["channel"];

const INTERVAL_LABELS = { 1: "Hver uke", 2: "Annenhver uke", 4: "Hver fjerde uke" } as const;

const DEFAULTS: Values = {
	firstDate: "",
	lastDate: "",
	intervalWeeks: 2,
	time: DEFAULT_MEETING_TIME,
	room: DEFAULT_MEETING_ROOM,
	noticeDays: 7,
	channel: { id: "", name: "" },
	template: { id: "", name: "" },
};

function SettingsGroup({
	title,
	children,
}: Readonly<{ title: string; children: React.ReactNode }>) {
	return (
		<Box as="fieldset">
			<legend className="sr-only">{title}</legend>
			<p aria-hidden className="border-b px-4 py-3 text-sm font-medium">
				{title}
			</p>
			<div className="grid gap-5 p-4">{children}</div>
		</Box>
	);
}

function LinkedField({
	label,
	hint,
	prefix = "",
	items,
	field,
}: Readonly<{
	label: string;
	hint: string;
	prefix?: string;
	items: readonly LinkedItem[] | undefined;
	field: FormField<LinkedItem>;
}>) {
	const { value } = field.state;
	return (
		<LabeledField field={field} label={label} description={hint}>
			{(control) => (
				<SearchSelect
					{...control}
					value={value.id || null}
					valueLabel={value.id ? `${prefix}${value.name}` : undefined}
					items={items?.map((item) => ({ id: item.id, label: `${prefix}${item.name}` }))}
					onChange={(itemId) =>
						field.handleChange(items?.find((item) => item.id === itemId) ?? { id: "", name: "" })
					}
					placeholder="Velg"
				/>
			)}
		</LabeledField>
	);
}

function SecretaryField({
	members,
	value,
	onChange,
}: Readonly<{
	members: readonly Member[];
	value: readonly Member["userId"][];
	onChange: (value: Member["userId"][]) => void;
}>) {
	return (
		<div className="grid gap-4">
			<p className="text-sm text-muted-foreground">
				Rollen går på rundgang mellom dem som er krysset av.
			</p>
			<div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
				{members.map(({ userId, name, position }) => (
					<Field key={userId} orientation="horizontal">
						<Checkbox
							id={`secretary-${userId}`}
							checked={value.includes(userId)}
							onCheckedChange={(checked) =>
								onChange(
									checked === true ? [...value, userId] : value.filter((other) => other !== userId),
								)
							}
						/>
						<FieldLabel htmlFor={`secretary-${userId}`} className="font-normal">
							{name} <span className="text-muted-foreground">{position}</span>
						</FieldLabel>
					</Field>
				))}
			</div>
		</div>
	);
}

function SettingsForm({
	saved,
	members,
}: Readonly<{ saved: Values | null; members: readonly Member[] }>) {
	const router = useRouter();
	const save = useMutation(api.boardMeetings.settings.save);
	const loadOptions = useAction(api.boardMeetings.actions.listOptions);
	const [options, setOptions] = useState<Options>();
	const [secretaries, setSecretaries] = useState(() =>
		members.filter(({ included }) => included).map(({ userId }) => userId),
	);
	const [saveError, setSaveError] = useState<string>();
	const { error: optionsError, run } = useAsyncAction();

	useEffect(() => {
		void run(() => loadOptions({}), setOptions, "Kunne ikke hente Slack-kanaler og maler.");
	}, [run, loadOptions]);

	const form = useForm({
		defaultValues: saved ?? DEFAULTS,
		validators: { onSubmit: meetingSettingsSchema },
		onSubmit: async ({ value }) => {
			setSaveError(undefined);
			try {
				await save({ ...value, secretaries });
				toast.success("Innstillingene er lagret.");
				router.push("/meetings");
			} catch (error) {
				setSaveError(getConvexErrorMessage(error, "Kunne ikke lagre innstillingene. Prøv igjen."));
			}
		},
	});
	const values = useSelector(form.store, (state) => state.values);
	const secretary = members.find(({ userId }) => secretaries.includes(userId))?.name;
	const hasFirstDate = isIsoDate(values.firstDate);
	const emptyOptions = optionsError ? [] : undefined;
	const problems = optionsError ? [optionsError] : (options?.problems ?? []);

	return (
		<form
			className="grid max-w-3xl gap-6"
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			{problems.map((problem) => (
				<Note key={problem} tone="warn" role="alert">
					{problem}
				</Note>
			))}
			<SettingsGroup title="Møteplan">
				<div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
					<form.Field name="firstDate">
						{(field) => (
							<DateField
								label="Første møte"
								description={
									hasFirstDate
										? `Møtene holdes på ${formatDay(values.firstDate, "longNoYear").split(" ")[0]}er.`
										: "Ukedagen gjelder for alle møtene."
								}
								field={field}
							/>
						)}
					</form.Field>
					<form.Field name="lastDate">
						{(field) => <DateField label="Siste møte" field={field} />}
					</form.Field>
				</div>
				<div className="grid gap-x-4 gap-y-5 sm:grid-cols-3">
					<form.Field name="intervalWeeks">
						{(field) => (
							<SelectField
								label="Hvor ofte"
								options={MEETING_INTERVALS}
								optionLabel={(weeks) => INTERVAL_LABELS[weeks]}
								field={field}
							/>
						)}
					</form.Field>
					<form.Field name="time">
						{(field) => <TextField label="Klokkeslett" type="time" field={field} />}
					</form.Field>
					<form.Field name="room">{(field) => <TextField label="Rom" field={field} />}</form.Field>
				</div>
			</SettingsGroup>
			<SettingsGroup title="Hvem kan være referent?">
				<SecretaryField members={members} value={secretaries} onChange={setSecretaries} />
			</SettingsGroup>
			<SettingsGroup title="Innkalling">
				<div className="grid gap-x-4 gap-y-5 sm:grid-cols-3">
					<form.Field name="noticeDays">
						{(field) => (
							<SelectField
								label="Send innkalling"
								options={NOTICE_DAYS}
								optionLabel={(days) => `${days} dager før`}
								field={field}
							/>
						)}
					</form.Field>
					<form.Field name="channel">
						{(field) => (
							<LinkedField
								label="Slack-kanal"
								hint="Kanaler der Navet Bot er medlem"
								prefix="#"
								items={options?.channels ?? emptyOptions}
								field={field}
							/>
						)}
					</form.Field>
					<form.Field name="template">
						{(field) => (
							<LinkedField
								label="Mal i Google Docs"
								hint="Dokumenter i Navet / Møter / Styremøter"
								items={options?.templates ?? emptyOptions}
								field={field}
							/>
						)}
					</form.Field>
				</div>
				<div className="grid gap-2 text-sm">
					<p className="font-medium">Slik blir innkallingen i Slack</p>
					<Box tone="muted" className="p-4 text-sm">
						<p className="font-semibold">Navet Bot</p>
						<p className="font-semibold">Neste styremøte</p>
						{hasFirstDate &&
							formatMeetingLines({ ...values, date: values.firstDate, secretary }).map((line) => (
								<p key={line}>{line}</p>
							))}
						<p className="text-primary">Åpne saksliste</p>
					</Box>
				</div>
			</SettingsGroup>

			<FieldError>{saveError}</FieldError>
			<div className="flex gap-2">
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<Button type="submit" disabled={isSubmitting}>
							{isSubmitting ? "Lagrer …" : "Lagre innstillingene"}
						</Button>
					)}
				</form.Subscribe>
				<Button type="button" variant="outline" asChild>
					<Link href="/meetings">Avbryt</Link>
				</Button>
			</div>
		</form>
	);
}

export function MeetingSettings() {
	const saved = useQuery(api.boardMeetings.settings.get, {});
	const members = useQuery(api.boardMeetings.settings.secretaries, {});
	return (
		<div className="grid gap-6">
			<Heading>Innstillinger for styremøter</Heading>
			{saved === undefined || members === undefined ? (
				<LoadingRegion label="Laster innstillinger">
					<FormSkeleton fields={5} actions={2} />
				</LoadingRegion>
			) : (
				<SettingsForm saved={saved} members={members} />
			)}
		</div>
	);
}
