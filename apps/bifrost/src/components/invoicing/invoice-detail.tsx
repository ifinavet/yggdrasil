"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { formatNokFromOre } from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Callout } from "@workspace/ui/components/products/callout";
import { Panel, PanelBody } from "@workspace/ui/components/products/panel";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Copy, ExternalLink } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { CancelInvoiceButton } from "./cancel-invoice-button";
import { ConfirmSponsorStart } from "./confirm-sponsor-start";
import { KIND_LABELS } from "./invoice-labels";
import { InvoicingBreadcrumb } from "./invoicing-breadcrumb";
import { MarkSentButton, MarkUnsentButton } from "./mark-sent-button";

type InvoiceDetails = NonNullable<FunctionReturnType<typeof api.invoicing.admin.get>>;
type ReadyPreview = Extract<InvoiceDetails["preview"], { kind: "ready" }>;

async function copy(text: string) {
	try {
		await navigator.clipboard.writeText(text);
		toast.success("Kopiert");
	} catch {
		toast.error("Kunne ikke kopiere. Merk og kopier teksten manuelt.");
	}
}

function CopyField({
	label,
	value,
	copyValue = value,
}: Readonly<{ label: string; value: string; copyValue?: string }>) {
	return (
		<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b py-3 last:border-b-0">
			<div className="min-w-0">
				<dt className="text-xs text-muted-foreground">{label}</dt>
				<dd className="mt-0.5 text-sm font-medium break-words whitespace-pre-wrap">{value}</dd>
			</div>
			<Button
				type="button"
				size="icon-sm"
				variant="ghost"
				aria-label={`Kopier ${label.toLowerCase()}`}
				title={`Kopier ${label.toLowerCase()}`}
				onClick={() => void copy(copyValue)}
			>
				<Copy className="size-4" />
			</Button>
		</div>
	);
}

function InvoiceFields({ preview }: Readonly<{ preview: ReadyPreview }>) {
	const { customer, invoiceText, yourReference, comment, line } = preview.details;
	const allFields = [
		`Kunde: ${customer.name}`,
		`Organisasjonsnummer: ${customer.organizationNumber}`,
		customer.email && `Faktura-e-post: ${customer.email}`,
		customer.billingDetails && `Fakturadetaljer: ${customer.billingDetails}`,
		`EHF: ${customer.ehfInvoice ? "Ja" : "Nei"}`,
		yourReference && `Deres referanse: ${yourReference}`,
		comment && `Kommentar: ${comment}`,
		`Fakturatekst: ${invoiceText}`,
		`Fakturalinje: ${line.description}`,
		`Beløp eks. mva: ${String(line.unitPrice / 100).replace(".", ",")}`,
		`Mva: ${line.vatRate} %`,
	]
		.filter(Boolean)
		.join("\n");

	return (
		<div className="space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 className="text-base font-semibold">Opplysninger til Fiken</h2>
				<div className="flex flex-wrap gap-2">
					<Button size="sm" variant="outline" onClick={() => void copy(allFields)}>
						<Copy className="size-4" />
						Kopier alt
					</Button>
					<Button asChild size="sm" variant="outline">
						<a href="https://fiken.no" target="_blank" rel="noopener noreferrer">
							Åpne Fiken <ExternalLink className="size-4" />
						</a>
					</Button>
				</div>
			</div>
			<div className="grid items-start gap-4 lg:grid-cols-2">
				<Panel>
					<PanelBody>
						<h3 className="mb-2 text-sm font-semibold">Kunde</h3>
						<dl>
							<CopyField label="Navn" value={customer.name} />
							<CopyField label="Organisasjonsnummer" value={customer.organizationNumber} />
							{customer.email && <CopyField label="Faktura-e-post" value={customer.email} />}
							{customer.billingDetails && (
								<CopyField label="Fakturadetaljer" value={customer.billingDetails} />
							)}
							<CopyField label="EHF" value={customer.ehfInvoice ? "Ja" : "Nei"} />
							{yourReference && <CopyField label="Deres referanse" value={yourReference} />}
							{comment && <CopyField label="Kommentar" value={comment} />}
						</dl>
					</PanelBody>
				</Panel>
				<Panel>
					<PanelBody>
						<h3 className="mb-2 text-sm font-semibold">Faktura</h3>
						<dl>
							<CopyField label="Fakturatekst" value={invoiceText} />
							<CopyField label="Fakturalinje" value={line.description} />
							<CopyField
								label="Beløp eks. mva"
								value={formatNokFromOre(line.unitPrice)}
								copyValue={String(line.unitPrice / 100).replace(".", ",")}
							/>
							<CopyField label="Mva" value={`${line.vatRate} %`} copyValue={String(line.vatRate)} />
						</dl>
					</PanelBody>
				</Panel>
			</div>
		</div>
	);
}

const START_DATE_CONSEQUENCE =
	"Arrangementer i avtaleperioden blir ikke fakturert, og datoen kan ikke endres etterpå.";

function InvoiceGuidance({
	invoice,
	preview,
	delivered,
}: Readonly<{
	invoice: InvoiceDetails["invoice"];
	preview: InvoiceDetails["preview"];
	delivered: boolean;
}>) {
	if (invoice.status === "sent") {
		return (
			<Callout tone="neutral">
				Merket som sendt{" "}
				{invoice.sentAt && formatOsloDate(invoice.sentAt, DATE_PATTERNS.numericDate)}. Opplysningene
				nedenfor viser grunnlaget som ble brukt da fakturaen ble merket som sendt.
			</Callout>
		);
	}
	const sponsorStartUnsettled = preview.kind === "reconcile" && invoice.cancelledForSponsor;
	if (invoice.status === "cancelled" && !sponsorStartUnsettled) {
		return (
			<Callout tone="neutral">
				Dette grunnlaget er avbrutt og skal ikke faktureres.
				{preview.kind === "ready" &&
					delivered &&
					" Er fakturaen allerede sendt i Fiken, marker den som sendt her."}
				{preview.kind === "reconcile" &&
					` Er fakturaen allerede sendt i Fiken, velg først datoen ${preview.company.name} ble hovedsponsor. ${START_DATE_CONSEQUENCE}`}
			</Callout>
		);
	}
	if (preview.kind === "reconcile") {
		return (
			<Callout tone="danger">
				{preview.error} Velg datoen {preview.company.name} ble hovedsponsor.{" "}
				{START_DATE_CONSEQUENCE}
			</Callout>
		);
	}
	if (preview.kind !== "ready") {
		return (
			<Callout tone="danger">
				{preview.kind === "fail" ? preview.error : "Grunnlaget er ikke lenger aktivt."} Kontroller
				grunnlaget før fakturering.
			</Callout>
		);
	}
	if (!delivered) {
		return (
			<Callout tone="neutral">
				Leveransen er planlagt {formatOsloDate(invoice.serviceAt, DATE_PATTERNS.numericDate)}. Den
				kan merkes som sendt etter at den er gjennomført.
			</Callout>
		);
	}
	return (
		<Callout tone="info">
			Opprett og send fakturaen i Fiken. Marker den som sendt her når du er ferdig.
		</Callout>
	);
}

export function InvoiceDetail({ id }: Readonly<{ id: Id<"invoices"> }>) {
	const data = useQuery(api.invoicing.admin.get, { invoiceId: id });
	if (data === undefined)
		return <p className="text-sm text-muted-foreground">Laster fakturagrunnlag...</p>;
	if (data === null) return <p className="text-muted-foreground">Fant ikke fakturaen.</p>;
	const { invoice, preview, companyId } = data;
	const ready = preview.kind === "ready";
	const delivered = invoice.serviceAt <= Date.now();

	return (
		<>
			<InvoicingBreadcrumb current={invoice.companyName} />
			<div className="flex flex-wrap items-start justify-between gap-4">
				<div>
					<div className="flex flex-wrap items-center gap-3">
						<h1 className="text-2xl font-semibold tracking-tight">
							{companyId ? (
								<Link className="text-primary hover:underline" href={`/companies/${companyId}`}>
									{invoice.companyName}
								</Link>
							) : (
								invoice.companyName
							)}
						</h1>
						{invoice.status === "cancelled" && <Badge variant="outline">Avbrutt</Badge>}
					</div>
					<p className="mt-1 text-sm text-muted-foreground">
						{invoice.invoiceText ?? KIND_LABELS[invoice.kind]}, {delivered ? "levert" : "planlagt"}{" "}
						{formatOsloDate(invoice.serviceAt, DATE_PATTERNS.numericDate)}
					</p>
				</div>
				{invoice.status !== "sent" && ready && delivered && (
					<MarkSentButton invoiceId={invoice._id} />
				)}
				{invoice.status === "sent" && <MarkUnsentButton invoiceId={invoice._id} />}
			</div>
			<div className="max-w-5xl space-y-5">
				<InvoiceGuidance invoice={invoice} preview={preview} delivered={delivered} />
				{ready && <InvoiceFields preview={preview} />}
				<div className="flex flex-wrap gap-2 pt-2 empty:hidden">
					{preview.kind === "reconcile" && <ConfirmSponsorStart companyId={preview.company._id} />}
					{invoice.status === "pending" && <CancelInvoiceButton invoiceId={invoice._id} />}
				</div>
			</div>
		</>
	);
}
