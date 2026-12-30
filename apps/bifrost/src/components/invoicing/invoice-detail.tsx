"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { formatNokFromOre } from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { SheetFooter, SheetHeader, SheetTitle } from "@workspace/ui/components/sheet";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { copyText } from "@workspace/ui/lib/copy-text";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Copy, ExternalLink } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { FINANCE_ROUTES } from "../finance/finance-routes";
import { CancelInvoiceButton } from "./cancel-invoice-button";
import { ConfirmSponsorStart } from "./confirm-sponsor-start";
import { KIND_LABELS } from "./invoice-labels";
import { MarkSentButton, MarkUnsentButton } from "./mark-sent-button";

type InvoiceDetails = NonNullable<FunctionReturnType<typeof api.invoicing.admin.get>>;
type ReadyPreview = Extract<InvoiceDetails["preview"], { kind: "ready" }>;
type InvoiceField = { label: string; value: string; copyValue?: string };

function copy(text: string) {
	copyText(text, "Kopiert", "Kunne ikke kopiere. Merk og kopier teksten manuelt.");
}

function CopyField({ label, value, copyValue = value }: Readonly<InvoiceField>) {
	return (
		<div className="flex items-center gap-3 py-2">
			<div className="min-w-0 flex-1">
				<dt className="text-xs text-muted-foreground">{label}</dt>
				<dd className="text-sm font-medium wrap-anywhere whitespace-pre-wrap">{value}</dd>
			</div>
			<Button
				type="button"
				size="icon-sm"
				variant="ghost"
				className="text-muted-foreground"
				aria-label={`Kopier ${label.toLowerCase()}`}
				title={`Kopier ${label.toLowerCase()}`}
				onClick={() => copy(copyValue)}
			>
				<Copy aria-hidden />
			</Button>
		</div>
	);
}

function listInvoiceFields({ details }: ReadyPreview): InvoiceField[] {
	const { customer, invoiceText, yourReference, comment, line } = details;
	const fields: { label: string; value?: string; copyValue?: string }[] = [
		{ label: "Kunde", value: customer.name },
		{ label: "Organisasjonsnummer", value: customer.organizationNumber },
		{ label: "Faktura-e-post", value: customer.email },
		{ label: "Fakturadetaljer", value: customer.billingDetails },
		{ label: "EHF", value: customer.ehfInvoice ? "Ja" : "Nei" },
		{ label: "Deres referanse", value: yourReference },
		{ label: "Kommentar", value: comment },
		{ label: "Fakturatekst", value: invoiceText },
		{ label: "Fakturalinje", value: line.description },
		{
			label: "Beløp eks. mva",
			value: formatNokFromOre(line.unitPrice),
			copyValue: String(line.unitPrice / 100).replace(".", ","),
		},
		{ label: "Mva i prosent", value: `${line.vatRate} %`, copyValue: String(line.vatRate) },
	];
	return fields.flatMap((field) => (field.value ? [{ ...field, value: field.value }] : []));
}

const START_DATE_CONSEQUENCE =
	"Arrangementer i avtaleperioden blir ikke fakturert, og datoen kan ikke endres etterpå.";

function MissingProductLink({ invoice, preview }: Readonly<Omit<InvoiceDetails, "companyId">>) {
	if (preview.kind !== "fail" || !preview.missing) return null;
	const isPriceMissing = preview.missing === "price" && invoice.product;
	return (
		<Button asChild size="sm" variant="outline">
			<Link
				href={
					isPriceMissing ? FINANCE_ROUTES.product(isPriceMissing._id) : FINANCE_ROUTES.eventTagging
				}
			>
				{isPriceMissing ? "Sett pris" : "Velg produkt"}
			</Link>
		</Button>
	);
}

function InvoiceGuidance({
	invoice,
	preview,
	isDelivered,
}: Readonly<Omit<InvoiceDetails, "companyId"> & { isDelivered: boolean }>) {
	if (invoice.status === "sent") {
		return (
			<Note tone="ok">
				Sendt {invoice.sentAt && formatOsloDate(invoice.sentAt, DATE_PATTERNS.numericDate)}
			</Note>
		);
	}
	const isSponsorStartUnsettled = preview.kind === "reconcile" && invoice.cancelledForSponsor;
	if (invoice.status === "cancelled" && !isSponsorStartUnsettled) {
		return (
			<Note tone="neutral">
				Avbrutt, skal ikke faktureres.
				{preview.kind === "ready" &&
					isDelivered &&
					" Er fakturaen allerede sendt i Fiken, marker den som sendt her."}
				{preview.kind === "reconcile" &&
					` Er fakturaen allerede sendt i Fiken, velg først datoen ${preview.company.name} ble hovedsponsor. ${START_DATE_CONSEQUENCE}`}
			</Note>
		);
	}
	if (preview.kind === "reconcile") {
		return (
			<Note tone="bad">
				{preview.error} Velg datoen {preview.company.name} ble hovedsponsor.{" "}
				{START_DATE_CONSEQUENCE}
			</Note>
		);
	}
	if (preview.kind !== "ready") {
		return (
			<Note tone="bad" action={<MissingProductLink invoice={invoice} preview={preview} />}>
				{preview.kind === "fail" ? preview.error : "Grunnlaget er ikke lenger aktivt."}
			</Note>
		);
	}
	if (isDelivered) return null;
	return (
		<Note tone="neutral">
			Kan merkes som sendt etter {formatOsloDate(invoice.serviceAt, DATE_PATTERNS.numericDate)}.
		</Note>
	);
}

function InvoiceHeader({
	title,
	description,
	isCancelled = false,
}: Readonly<{ title: ReactNode; description?: ReactNode; isCancelled?: boolean }>) {
	return (
		<SheetHeader className="border-b pr-14">
			<div className="flex flex-wrap items-center gap-2">
				<SheetTitle className="text-lg wrap-anywhere">{title}</SheetTitle>
				{isCancelled && <Badge variant="outline">Avbrutt</Badge>}
			</div>
			{description && <div className="text-sm text-muted-foreground">{description}</div>}
		</SheetHeader>
	);
}

export function InvoiceDetail({ id }: Readonly<{ id: Id<"invoices"> }>) {
	const data = useQuery(api.invoicing.admin.get, { invoiceId: id });
	if (data === undefined)
		return (
			<>
				<InvoiceHeader title="Faktura" description={<Skeleton className="h-4 w-48" />} />
				<LoadingRegion label="Laster fakturagrunnlag" className="p-4">
					<ListSkeleton rows={5} />
				</LoadingRegion>
			</>
		);
	if (data === null) return <InvoiceHeader title="Fant ikke fakturaen" />;
	const { invoice, preview, companyId } = data;
	const fields = preview.kind === "ready" ? listInvoiceFields(preview) : [];
	const isDelivered = invoice.serviceAt <= Date.now();
	const companyName = invoice.companyName || "Ukjent bedrift";

	return (
		<>
			<InvoiceHeader
				title={
					companyId ? (
						<Link className="hover:underline" href={`/companies/${companyId}`}>
							{companyName}
						</Link>
					) : (
						companyName
					)
				}
				description={`${invoice.product?.name ?? KIND_LABELS[invoice.kind]}, ${isDelivered ? "levert" : "planlagt"} ${formatOsloDate(invoice.serviceAt, DATE_PATTERNS.numericDate)}`}
				isCancelled={invoice.status === "cancelled"}
			/>
			<div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
				<InvoiceGuidance invoice={invoice} preview={preview} isDelivered={isDelivered} />
				{preview.kind === "reconcile" && <ConfirmSponsorStart companyId={preview.company._id} />}
				{fields.length > 0 && (
					<dl className="divide-y">
						{fields.map((field) => (
							<CopyField key={field.label} {...field} />
						))}
					</dl>
				)}
			</div>
			<SheetFooter className="border-t">
				{fields.length > 0 && (
					<div className="grid grid-cols-2 gap-2">
						<Button
							variant="outline"
							onClick={() =>
								copy(
									fields
										.map(({ label, value, copyValue }) => `${label}: ${copyValue ?? value}`)
										.join("\n"),
								)
							}
						>
							<Copy aria-hidden />
							Kopier alt
						</Button>
						<Button asChild variant="outline">
							<a href={FINANCE_ROUTES.fiken} target="_blank" rel="noopener noreferrer">
								<ExternalLink aria-hidden />
								Åpne Fiken
							</a>
						</Button>
					</div>
				)}
				{invoice.status !== "sent" && preview.kind === "ready" && isDelivered && (
					<MarkSentButton invoiceId={invoice._id} />
				)}
				{invoice.status === "sent" && <MarkUnsentButton invoiceId={invoice._id} />}
				{invoice.status === "pending" && <CancelInvoiceButton invoiceId={invoice._id} />}
			</SheetFooter>
		</>
	);
}
