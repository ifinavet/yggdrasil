"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { AGE_CHOICES, DELIVERY_LABELS } from "@workspace/shared/events/planning";
import { splitPlanningEmail } from "@workspace/shared/events/planning-email";
import { matchRowProduct } from "@workspace/shared/products";
import { convertOsloDateTime, DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { EventPlanningForm } from "@workspace/ui/components/event-planning-form";
import { Field, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Textarea } from "@workspace/ui/components/textarea";
import { Heading } from "@workspace/ui/components/title";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useEventProducts } from "@/components/products/product-name";
import { ContactNameInput } from "../companies/contact-name-input";
import { FoodItemSelect } from "./food/food-item-select";

type PlanningData = FunctionReturnType<typeof api.events.planning.admin.get>;
type Mode = "prepare" | "preview" | "review" | "delivery";
const titles: Record<Mode, string> = {
	prepare: "Klargjør første kontakt",
	preview: "Se over invitasjonen",
	review: "Gjennomgå bedriftens svar",
	delivery: "Levering og oppfølging",
};

export function usePlanningMode() {
	const params = useSearchParams();
	const router = useRouter();
	const pathname = usePathname();
	const value = params.get("planning");
	const mode = value && value in titles ? (value as Mode) : null;
	function openMode(nextMode: Mode | null) {
		const search = new URLSearchParams(params);
		if (nextMode) search.set("planning", nextMode);
		else search.delete("planning");
		const query = search.toString();
		router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
	}
	return { mode, openMode };
}

export function EventPlanningDialog({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const data = useQuery(api.events.planning.admin.get, { eventId });
	const { mode, openMode: open } = usePlanningMode();
	if (!data) return null;
	return (
		<Dialog
			open={!!mode}
			onOpenChange={(isOpen) => {
				if (!isOpen) open(null);
			}}
		>
			<DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle>{mode ? titles[mode] : "Planlegging"}</DialogTitle>
					<DialogDescription className="flex flex-wrap gap-x-4 gap-y-1">
						<span>{data.company.companyName}</span>
						<span>{formatOsloDate(data.event.eventStart, DATE_PATTERNS.dayMonthYear)}</span>
					</DialogDescription>
				</DialogHeader>
				{mode === "prepare" && (
					<Preparation
						key={data.planning?.revision ?? 0}
						data={data}
						onSaved={() => open("preview")}
					/>
				)}
				{mode === "preview" && <Invitation data={data} openMode={open} />}
				{mode === "review" && (
					<Review key={data.submission?._id} data={data} onDone={() => open(null)} />
				)}
				{mode === "delivery" && <Delivery data={data} openMode={open} />}
			</DialogContent>
		</Dialog>
	);
}

function Preparation({ data, onSaved }: Readonly<{ data: PlanningData; onSaved: () => void }>) {
	const searchAddresses = useAction(api.jobListingOrders.addressSearch.searchAddresses);
	const savePreparation = useMutation(api.events.planning.admin.savePreparation);
	const [contactNameId, setContactNameId] = useState<string>();
	const [contactName, setContactName] = useState(data.initial.contactName);
	const [contactEmail, setContactEmail] = useState(data.initial.contactEmail);
	const [signature, setSignature] = useState(data.initial.signature);
	const [productId, setProductId] = useState(data.initial.productId);
	const products = useEventProducts();
	return (
		<EventPlanningForm
			searchAddresses={searchAddresses}
			initial={data.initial.answers}
			productId={productId}
			products={products}
			capacityLimit={products.find((product) => product._id === productId)?.maxStudents ?? 1000}
			submitLabel="Lagre og se over e-posten"
			onSubmit={async (answers) => {
				await savePreparation({
					eventId: data.event._id,
					revision: data.planning?.revision ?? 0,
					contactName,
					contactEmail,
					signature,
					productId,
					answers,
				});
				onSaved();
			}}
			header={
				<div className="space-y-5">
					{data.previousReport && (
						<a
							className="text-sm underline"
							href={data.previousReport}
							target="_blank"
							rel="noreferrer"
						>
							Les rapporten fra forrige arrangement
						</a>
					)}
					<Field>
						<FieldLabel htmlFor={contactNameId}>Bedriftens kontaktperson</FieldLabel>
						<ContactNameInput
							label="Bedriftens kontaktperson"
							companyId={data.event.hostingCompany}
							value={contactName}
							maxLength={150}
							onInputId={setContactNameId}
							onChange={setContactName}
							onPick={({ name, email }) => {
								setContactName(name);
								setContactEmail(email ?? "");
							}}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="planning-contact-email">Kontaktpersonens e-post</FieldLabel>
						<Input
							id="planning-contact-email"
							type="email"
							value={contactEmail}
							maxLength={254}
							onChange={(e) => setContactEmail(e.target.value)}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="planning-package">Avtalt arrangementstype</FieldLabel>
						<OptionSelect
							id="planning-package"
							value={productId}
							placeholder="Velg arrangementstype"
							clearLabel="Velg arrangementstype"
							onClear={() => setProductId(undefined)}
							onChange={setProductId}
							options={products
								.filter((product) => product.active || product._id === productId)
								.map((product) => product._id)}
							optionLabel={(id) => products.find((product) => product._id === id)?.name}
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="planning-signature">Arrangørens signatur</FieldLabel>
						<Textarea
							id="planning-signature"
							rows={4}
							maxLength={2000}
							value={signature}
							onChange={(e) => setSignature(e.target.value)}
						/>
					</Field>
				</div>
			}
		/>
	);
}

function ActionButton({
	action,
	children,
	disabled = false,
	variant = "default",
}: Readonly<{
	action: () => Promise<unknown>;
	children: React.ReactNode;
	disabled?: boolean;
	variant?: "default" | "outline";
}>) {
	const { isPending, run } = useAsyncAction(toast.error);

	return (
		<Button
			variant={variant}
			disabled={disabled || isPending}
			onClick={() => void run(action, undefined, "Handlingen feilet. Prøv igjen.")}
		>
			{isPending ? "Arbeider …" : children}
		</Button>
	);
}

function Invitation({
	data,
	openMode,
}: Readonly<{ data: PlanningData; openMode: (mode: Mode | null) => void }>) {
	const send = useMutation(api.events.planning.admin.send);
	if (!data.preview || !data.planning) return <p>Lagre opplysningene før du sender.</p>;
	const { envelope, blockers, fingerprint } = data.preview;
	const { body, signature } = splitPlanningEmail(envelope.text);
	const revision = data.planning.revision;
	return (
		<div className="space-y-5">
			<dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
				{[
					["Fra", envelope.from],
					["Til", envelope.to],
					["Kopi", envelope.cc.join(", ")],
					["Svar til", envelope.replyTo.join(", ")],
					["Emne", envelope.subject],
				].map(([label, value]) => (
					<div key={label} className="contents">
						<dt className="font-medium">{label}</dt>
						<dd className="break-words">{value || "Mangler"}</dd>
					</div>
				))}
			</dl>
			<Box tone="plain" className="p-5">
				<p className="text-sm leading-relaxed whitespace-pre-line">{body}</p>
				<div className="mt-5 inline-block rounded-md bg-primary px-4 py-2 text-primary-foreground">
					Planlegg bedriftspresentasjon
				</div>
				{signature && (
					<p className="mt-5 text-sm leading-relaxed whitespace-pre-line">{signature}</p>
				)}
			</Box>
			{blockers.length > 0 && (
				<ul role="alert" className="list-inside list-disc text-sm text-destructive">
					{blockers.map((blocker) => (
						<li key={blocker}>{blocker}</li>
					))}
				</ul>
			)}
			<div className="flex flex-wrap gap-2">
				<Button variant="outline" onClick={() => openMode("prepare")}>
					Endre opplysninger
				</Button>
				<ActionButton
					disabled={blockers.length > 0 || data.planning.status === "invited"}
					action={async () => {
						await send({ eventId: data.event._id, revision, fingerprint });
						toast.success("Invitasjonen er lagt i sendekøen.");
						openMode("delivery");
					}}
				>
					Send invitasjon
				</ActionButton>
			</div>
		</div>
	);
}

function Review({ data, onDone }: Readonly<{ data: PlanningData; onDone: () => void }>) {
	const products = useEventProducts();
	const searchAddresses = useAction(api.jobListingOrders.addressSearch.searchAddresses);
	const saveReview = useMutation(api.events.planning.admin.saveReview);
	const approve = useMutation(api.events.planning.admin.approve);
	const [isPreviewShown, setIsPreviewShown] = useState(false);
	const [foodItem, setFoodItem] = useState(data.event.foodItem);
	const [registrationOpens, setRegistrationOpens] = useState(
		formatOsloDate(data.event.registrationOpens, DATE_PATTERNS.inputDateTime),
	);
	const [isAcknowledged, setIsAcknowledged] = useState(false);
	const [loadedSnapshot] = useState(data.snapshot);
	const submission = data.submission;
	if (submission?.status !== "ready")
		return <p>Det finnes ingen svar som venter på godkjenning.</p>;
	const hasConflict = submission.baseEvent !== loadedSnapshot;
	return (
		<div className="space-y-5">
			{hasConflict && (
				<Box as="details" tone="plain" className="space-y-3 p-4" open>
					<summary className="cursor-pointer font-medium">
						Arrangementet er endret. Se gjeldende innhold
					</summary>
					<h3 className="font-semibold">{data.event.title}</h3>
					<p>{data.event.teaser}</p>
					<SafeHtml
						html={data.event.description}
						className="prose prose-sm dark:prose-invert max-w-none"
					/>
					<div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
						<span>{data.event.location}</span>
						<span>{formatOsloDate(data.event.eventStart, "d. MMM yyyy HH:mm")}</span>
						<span>{data.event.participationLimit} plasser</span>
						<span>{data.event.language}</span>
						<span>{data.event.ageRestriction}</span>
					</div>
				</Box>
			)}
			{!isPreviewShown ? (
				<EventPlanningForm
					searchAddresses={searchAddresses}
					key={submission.revision}
					initial={submission.draft}
					productId={data.initial.productId}
					products={products}
					capacityLimit={data.capacityLimit}
					submitLabel="Lagre og forhåndsvis"
					onSubmit={async (answers) => {
						await saveReview({
							submissionId: submission._id,
							revision: submission.revision,
							answers,
						});
						setIsPreviewShown(true);
					}}
				/>
			) : (
				<>
					<Box as="article" tone="plain" className="space-y-4 p-5">
						<Heading>{submission.draft.title}</Heading>
						<p className="font-medium">{submission.draft.teaser}</p>
						<SafeHtml
							html={submission.draft.description}
							className="prose prose-sm dark:prose-invert max-w-none"
						/>
						<div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
							<span>{submission.draft.location}</span>
							<span>{submission.draft.startTime}</span>
							<span>{submission.draft.capacity} plasser</span>
							<span>{submission.draft.language}</span>
							<span>{AGE_CHOICES[submission.draft.ageRestriction]}</span>
						</div>
					</Box>
					{submission.draft.requestedProductId &&
						submission.draft.requestedProductId !== data.initial.productId && (
							<p className="text-sm">
								Bedriften ønsker{" "}
								{matchRowProduct(products, {
									productId: submission.draft.requestedProductId,
								})?.name.toLowerCase()}
								. Avklar endringen med bedriften. Publisering endrer ikke den avtalte pakken.
							</p>
						)}
					<Field>
						<FieldLabel htmlFor="planning-food-item">Mat på arrangementssiden</FieldLabel>
						<FoodItemSelect
							id="planning-food-item"
							value={foodItem}
							onChange={setFoodItem}
							canCreate
						/>
					</Field>
					<Field>
						<FieldLabel htmlFor="planning-registration">Påmeldingen åpner (norsk tid)</FieldLabel>
						<Input
							id="planning-registration"
							type="datetime-local"
							value={registrationOpens}
							onChange={(e) => setRegistrationOpens(e.target.value)}
						/>
					</Field>
					{hasConflict && (
						<Box as="label" tone="plain" className="flex items-start gap-3 p-3 text-sm">
							<Checkbox
								checked={isAcknowledged}
								onCheckedChange={(next) => setIsAcknowledged(next === true)}
								className="mt-0.5"
							/>
							<span>Jeg har sammenlignet endringene og vil publisere dette utkastet.</span>
						</Box>
					)}
					<div className="flex flex-wrap gap-2">
						<Button variant="outline" onClick={() => setIsPreviewShown(false)}>
							Fortsett redigering
						</Button>
						<ActionButton
							disabled={!foodItem || !registrationOpens || (hasConflict && !isAcknowledged)}
							action={async () => {
								if (!foodItem) return;
								const [date, time] = registrationOpens.split("T");
								if (!date || !time)
									throw new ConvexError("Velg dato og klokkeslett for påmeldingen.");
								const result = await approve({
									submissionId: submission._id,
									revision: submission.revision,
									expectedEvent: loadedSnapshot,
									acknowledgeChanges: isAcknowledged,
									foodItem,
									registrationOpens: convertOsloDateTime(date, time),
								});
								if (!result.ok) throw new ConvexError(result.error ?? null);
								toast.success("Arrangementet er godkjent og publisert.");
								onDone();
							}}
						>
							Godkjenn og publiser
						</ActionButton>
					</div>
				</>
			)}
		</div>
	);
}

function Delivery({
	data,
	openMode,
}: Readonly<{ data: PlanningData; openMode: (mode: Mode) => void }>) {
	const reopen = useMutation(api.events.planning.admin.reopen);
	const retryEmail = useMutation(api.events.planning.admin.retryEmail);
	const resolveEmail = useMutation(api.events.planning.admin.resolveEmail);
	const resolveManually = useMutation(api.events.planning.admin.resolveManually);
	const [note, setNote] = useState("");
	return (
		<div className="space-y-6">
			{data.emails.length === 0 && (
				<p className="text-sm text-muted-foreground">Ingen e-post er sendt ennå.</p>
			)}
			<Field>
				<FieldLabel htmlFor="planning-followup">Hva er fulgt opp?</FieldLabel>
				<Textarea
					id="planning-followup"
					value={note}
					maxLength={2000}
					onChange={(e) => setNote(e.target.value)}
					placeholder="Beskriv hva dere har gjort, og hva som er avtalt."
				/>
			</Field>
			{data.emails.map((email) => (
				<div key={email._id} className="space-y-2 border-b pb-5 text-sm">
					<div className="flex flex-wrap justify-between gap-2">
						<strong>{email.kind === "invitation" ? "Invitasjon" : "E-postbekreftelse"}</strong>
						<span>{DELIVERY_LABELS[email.status]}</span>
					</div>
					<p className="break-all">{email.envelope.to}</p>
					<p className="text-muted-foreground">
						{formatOsloDate(email._creationTime, "d. MMM yyyy HH:mm")}
					</p>
					{email.error && !email.resolvedAt && (
						<p role="alert" className="text-destructive">
							{email.error}
						</p>
					)}
					{email.resolution && <p>Oppfølging: {email.resolution}</p>}
					{email.url && (
						<a href={email.url} target="_blank" rel="noreferrer" className="block underline">
							Åpne lokal forhåndsvisning
						</a>
					)}
					{!email.resolvedAt && email.kind === "invitation" && email.status === "failed" && (
						<ActionButton action={() => retryEmail({ id: email._id })}>
							Prøv sending på nytt
						</ActionButton>
					)}
					{email.error && !email.resolvedAt && (
						<ActionButton
							variant="outline"
							disabled={!note.trim()}
							action={() => resolveEmail({ id: email._id, note })}
						>
							Marker som fulgt opp
						</ActionButton>
					)}
				</div>
			))}
			<details className="space-y-3">
				<summary className="cursor-pointer font-medium">
					Ny invitasjon eller manuell oppfølging
				</summary>
				<p className="text-sm text-muted-foreground">
					Klargjør en ny invitasjon for å endre mottaker. Den gamle skjemalenken slutter da å virke.
					Manuell oppfølging avslutter forespørselen.
				</p>
				<ActionButton
					variant="outline"
					action={async () => {
						await reopen({ eventId: data.event._id });
						openMode("prepare");
					}}
				>
					Klargjør ny invitasjon
				</ActionButton>

				<ActionButton
					variant="outline"
					disabled={!note.trim()}
					action={async () => {
						await resolveManually({ eventId: data.event._id, note });
						toast.success("Manuell oppfølging er registrert.");
					}}
				>
					Avslutt med manuell oppfølging
				</ActionButton>
				{data.planning?.manualNote && (
					<p className="text-sm">Tidligere oppfølging: {data.planning.manualNote}</p>
				)}
			</details>
		</div>
	);
}
