"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import {
	DEFAULT_MEETING_ROOM,
	DEFAULT_MEETING_TIME,
	MEETING_INTERVALS,
	meetingLines,
	meetingSettingsSchema,
	NOTICE_DAYS,
	type MeetingSettings as Values,
} from "@workspace/shared/board-meetings";
import { formatSemesterDay, isIsoDate } from "@workspace/shared/time";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { DatePicker } from "@workspace/ui/components/date-picker";
import { Field, FieldDescription, FieldError, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import { Note } from "@workspace/ui/components/note";
import { SearchSelect } from "@workspace/ui/components/search-select";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { Skeleton } from "@workspace/ui/components/skeleton";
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

type FieldState<Value> = {
	state: { value: Value; meta: { isValid: boolean; errors: unknown[] } };
	handleChange: (value: Value) => void;
};

function SettingsField<Value>({
	id,
	label,
	hint,
	field,
	children,
}: Readonly<{
	id: string;
	label: string;
	hint?: string;
	field: FieldState<Value>;
	children: React.ReactNode;
}>) {
	const { isValid, errors } = field.state.meta;
	return (
		<Field data-invalid={!isValid}>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			{children}
			{hint && <FieldDescription>{hint}</FieldDescription>}
			{!isValid && <FieldError errors={errors as { message?: string }[]} />}
		</Field>
	);
}

function SettingsGroup({
	title,
	children,
}: Readonly<{ title: string; children: React.ReactNode }>) {
	return (
		<fieldset className="rounded-lg border bg-card">
			<legend className="sr-only">{title}</legend>
			<p aria-hidden className="border-b px-4 py-3 text-sm font-medium">
				{title}
			</p>
			<div className="grid gap-5 p-4">{children}</div>
		</fieldset>
	);
}

function DateField({
	id,
	label,
	hint,
	field,
}: Readonly<{ id: string; label: string; hint?: string; field: FieldState<string> }>) {
	return (
		<SettingsField id={id} label={label} hint={hint} field={field}>
			<DatePicker
				id={id}
				value={field.state.value}
				onChange={field.handleChange}
				invalid={!field.state.meta.isValid}
			/>
		</SettingsField>
	);
}

function InputField({
	id,
	label,
	type,
	field,
}: Readonly<{ id: string; label: string; type?: "time"; field: FieldState<string> }>) {
	return (
		<SettingsField id={id} label={label} field={field}>
			<Input
				id={id}
				type={type}
				value={field.state.value}
				onChange={(event) => field.handleChange(event.target.value)}
				aria-invalid={!field.state.meta.isValid}
			/>
		</SettingsField>
	);
}

function NumberSelectField<Value extends number>({
	id,
	label,
	options,
	optionLabel,
	field,
}: Readonly<{
	id: string;
	label: string;
	options: readonly Value[];
	optionLabel: (option: Value) => string;
	field: FieldState<Value>;
}>) {
	return (
		<SettingsField id={id} label={label} field={field}>
			<Select
				value={String(field.state.value)}
				onValueChange={(value) => field.handleChange(Number(value) as Value)}
			>
				<SelectTrigger id={id} className="w-full">
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option} value={String(option)}>
							{optionLabel(option)}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</SettingsField>
	);
}

function LinkedField({
	id,
	label,
	hint,
	prefix = "",
	items,
	field,
}: Readonly<{
	id: string;
	label: string;
	hint: string;
	prefix?: string;
	items: readonly LinkedItem[] | undefined;
	field: FieldState<LinkedItem>;
}>) {
	const { value } = field.state;
	return (
		<SettingsField id={id} label={label} hint={hint} field={field}>
			<SearchSelect
				id={id}
				value={value.id || null}
				valueLabel={value.id ? `${prefix}${value.name}` : undefined}
				items={items?.map((item) => ({ id: item.id, label: `${prefix}${item.name}` }))}
				onChange={(itemId) =>
					field.handleChange(items?.find((item) => item.id === itemId) ?? { id: "", name: "" })
				}
				placeholder="Velg"
				aria-invalid={!field.state.meta.isValid}
			/>
		</SettingsField>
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
				setSaveError(convexErrorMessage(error, "Kunne ikke lagre innstillingene. Prøv igjen."));
			}
		},
	});
	const values = useSelector(form.store, (state) => state.values);
	const secretary = members.find(({ userId }) => secretaries.includes(userId))?.name;
	const hasFirstDate = isIsoDate(values.firstDate);
	const noItems = optionsError ? [] : undefined;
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
								id="first-date"
								label="Første møte"
								hint={
									hasFirstDate
										? `Møtene holdes på ${formatSemesterDay(values.firstDate, "longNoYear").split(" ")[0]}er.`
										: "Ukedagen gjelder for alle møtene."
								}
								field={field}
							/>
						)}
					</form.Field>
					<form.Field name="lastDate">
						{(field) => <DateField id="last-date" label="Siste møte" field={field} />}
					</form.Field>
				</div>
				<div className="grid gap-x-4 gap-y-5 sm:grid-cols-3">
					<form.Field name="intervalWeeks">
						{(field) => (
							<NumberSelectField
								id="interval"
								label="Hvor ofte"
								options={MEETING_INTERVALS}
								optionLabel={(weeks) => INTERVAL_LABELS[weeks]}
								field={field}
							/>
						)}
					</form.Field>
					<form.Field name="time">
						{(field) => <InputField id="time" label="Klokkeslett" type="time" field={field} />}
					</form.Field>
					<form.Field name="room">
						{(field) => <InputField id="room" label="Rom" field={field} />}
					</form.Field>
				</div>
			</SettingsGroup>
			<SettingsGroup title="Hvem kan være referent?">
				<SecretaryField members={members} value={secretaries} onChange={setSecretaries} />
			</SettingsGroup>
			<SettingsGroup title="Innkalling">
				<div className="grid gap-x-4 gap-y-5 sm:grid-cols-3">
					<form.Field name="noticeDays">
						{(field) => (
							<NumberSelectField
								id="notice-days"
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
								id="channel"
								label="Slack-kanal"
								hint="Kanaler der Navet Bot er medlem"
								prefix="#"
								items={options?.channels ?? noItems}
								field={field}
							/>
						)}
					</form.Field>
					<form.Field name="template">
						{(field) => (
							<LinkedField
								id="template"
								label="Mal i Google Docs"
								hint="Dokumenter i Navet / Møter / Styremøter"
								items={options?.templates ?? noItems}
								field={field}
							/>
						)}
					</form.Field>
				</div>
				<div className="grid gap-2 text-sm">
					<p className="font-medium">Slik blir innkallingen i Slack</p>
					<div className="rounded-lg border bg-muted/40 p-4 text-sm">
						<p className="font-semibold">Navet Bot</p>
						<p className="font-semibold">Neste styremøte</p>
						{hasFirstDate &&
							meetingLines({ ...values, date: values.firstDate, secretary }).map((line) => (
								<p key={line}>{line}</p>
							))}
						<p className="text-primary">Åpne saksliste</p>
					</div>
				</div>
			</SettingsGroup>

			{saveError && (
				<p role="alert" className="text-sm font-medium text-destructive">
					{saveError}
				</p>
			)}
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
			<h2 className="text-2xl font-semibold tracking-tight">Innstillinger for styremøter</h2>
			{saved === undefined || members === undefined ? (
				<Skeleton className="h-96 w-full" />
			) : (
				<SettingsForm saved={saved} members={members} />
			)}
		</div>
	);
}
