"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { LISTING_COLORS } from "@workspace/shared/constants";
import {
	type JobListingOrderSettings,
	REJECTION_MAX_LENGTH,
} from "@workspace/shared/job-listing-orders";
import { formatNokFromOre } from "@workspace/shared/products";
import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { formatDay } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { Label } from "@workspace/ui/components/label";
import { TextSkeleton } from "@workspace/ui/components/loading-skeletons";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import { Textarea } from "@workspace/ui/components/textarea";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { CompanyUpdateReview } from "./company-update-review";
import { OrderItemEditor } from "./order-item-editor";
import { findApprovalBlocker, formatBilling, type ReviewOrder as Order } from "./order-review";

type OrderItem = Order["items"][number];

export function OrderReviewDialog({
	orderId,
	onClose,
}: Readonly<{ orderId: Id<"jobListingOrders"> | undefined; onClose: () => void }>) {
	return (
		<Dialog open={orderId !== undefined} onOpenChange={(open) => !open && onClose()}>
			<DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
				{orderId && <OrderReviewContent orderId={orderId} onClose={onClose} />}
			</DialogContent>
		</Dialog>
	);
}

function OrderReviewContent({
	orderId,
	onClose,
}: Readonly<{ orderId: Id<"jobListingOrders">; onClose: () => void }>) {
	const order = useQuery(api.jobListingOrders.admin.getOrder, { orderId });
	const settings = useQuery(api.jobListingOrders.settings.current, {});

	if (order === undefined || settings === undefined) {
		return (
			<>
				<DialogHeader>
					<DialogTitle>Bestilling</DialogTitle>
					<DialogDescription className="sr-only">Henter bestillingen</DialogDescription>
				</DialogHeader>
				<div inert className="space-y-8">
					<TextSkeleton lines={4} />
					<TextSkeleton lines={6} />
				</div>
			</>
		);
	}
	if (order === null) {
		return (
			<DialogHeader>
				<DialogTitle>Bestilling</DialogTitle>
				<DialogDescription>Fant ikke bestillingen.</DialogDescription>
			</DialogHeader>
		);
	}
	return <OrderReview order={order} settings={settings} onClose={onClose} />;
}

function OrderReview({
	order,
	settings,
	onClose,
}: Readonly<{ order: Order; settings: JobListingOrderSettings; onClose: () => void }>) {
	const companyName = order.company?.name ?? order.reference;
	const billing = formatBilling(order.billing);

	return (
		<>
			<DialogHeader>
				<DialogTitle className="flex flex-wrap items-center gap-2">
					{companyName}
					{order.isNewCompany && <Badge variant="secondary">Ny bedrift</Badge>}
				</DialogTitle>
				<DialogDescription>
					{order.reference}, {order.productName}
				</DialogDescription>
			</DialogHeader>

			<dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
				<Detail label="Kontaktperson">
					{[order.contact.name, order.contact.email, order.contact.phone]
						.filter(Boolean)
						.join(", ")}
				</Detail>
				{billing && <Detail label="Faktura">{billing}</Detail>}
				{order.ehfInvoice && <Detail label="EHF-faktura">Ja</Detail>}
				{order.company && order.isNewCompany && (
					<Detail label="Organisasjonsnummer">
						{[formatOrgNumber(order.company.orgNumber), order.company.registryName]
							.filter(Boolean)
							.join(", ")}
					</Detail>
				)}
				<Detail label="Antall annonser">{order.quantity}</Detail>
				<Detail label="Pris">{formatNokFromOre(order.priceOre)}</Detail>
				{order.note && <Detail label="Kommentar">{order.note}</Detail>}
				{order.feedback && <Detail label="Tilbakemelding">{order.feedback}</Detail>}
			</dl>

			{order.update && <CompanyUpdateReview update={order.update} />}

			<ul className="flex flex-col gap-4">
				{order.items.map((item) => (
					<li key={item._id}>
						<OrderItemReview
							item={item}
							settings={settings}
							companyName={companyName}
							logoUrl={order.company?.logoUrl ?? null}
							isEditable={order.status === "confirmed"}
						/>
					</li>
				))}
			</ul>

			{order.status === "confirmed" && <OrderDecision order={order} onClose={onClose} />}
		</>
	);
}

function Detail({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<>
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="whitespace-pre-line">{children}</dd>
		</>
	);
}

function OrderItemReview({
	item,
	settings,
	companyName,
	logoUrl,
	isEditable,
}: Readonly<{
	item: OrderItem;
	settings: JobListingOrderSettings;
	companyName: string;
	logoUrl: string | null;
	isEditable: boolean;
}>) {
	const [isEditing, setIsEditing] = useState(false);
	const { _id, position, ...listing } = item;

	if (isEditing) {
		return (
			<Box tone="plain" className="p-4">
				<OrderItemEditor
					itemId={_id}
					listing={listing}
					settings={settings}
					onDone={() => setIsEditing(false)}
				/>
			</Box>
		);
	}

	return (
		<Box as="article" tone="plain" className="overflow-hidden">
			<div
				className={cn(
					"bg-white px-4 py-2 text-sm font-semibold text-black",
					LISTING_COLORS[item.type],
				)}
			>
				{item.type}
			</div>
			<div className="flex flex-col gap-4 p-4">
				<div className="flex items-start justify-between gap-4">
					<div className="flex items-center gap-3">
						<CompanyLogo name={companyName} url={logoUrl} size="lg" />
						<div className="flex flex-col">
							<span className="text-lg font-semibold text-primary">{item.title}</span>
							<span className="text-sm text-muted-foreground">{companyName}</span>
						</div>
					</div>
					{isEditable && (
						<Button variant="outline" size="sm" onClick={() => setIsEditing(true)}>
							Rediger
						</Button>
					)}
				</div>
				<p>{item.teaser}</p>
				<p className="text-sm">
					<span className="text-muted-foreground">Søknadsfrist: </span>
					{formatDay(item.deadline, "dayMonthYear")}
				</p>
				<SafeHtml html={item.description} className="prose prose-sm dark:prose-invert max-w-none" />
				<a
					href={item.applicationUrl}
					target="_blank"
					rel="noreferrer"
					className="text-sm break-all text-primary underline"
				>
					{item.applicationUrl}
				</a>
			</div>
		</Box>
	);
}

function OrderDecision({ order, onClose }: Readonly<{ order: Order; onClose: () => void }>) {
	const router = useRouter();
	const approve = useMutation(api.jobListingOrders.admin.approve);
	const reject = useMutation(api.jobListingOrders.admin.reject);
	const [isRejecting, setIsRejecting] = useState(false);
	const [reason, setReason] = useState("");
	const [isSubmitting, setIsSubmitting] = useState(false);
	const blocker = findApprovalBlocker(order.update);

	async function runOrderAction(action: () => Promise<unknown>, success: string, fallback: string) {
		setIsSubmitting(true);
		try {
			await action();
			toast.success(success);
			onClose();
			router.refresh();
		} catch (error) {
			toast.error(getConvexErrorMessage(error, fallback));
		} finally {
			setIsSubmitting(false);
		}
	}

	if (isRejecting) {
		return (
			<div className="flex flex-col gap-3">
				<Label htmlFor="rejection-reason">Begrunnelse</Label>
				<Textarea
					id="rejection-reason"
					rows={4}
					maxLength={REJECTION_MAX_LENGTH}
					value={reason}
					onChange={(event) => setReason(event.target.value)}
				/>
				<DialogFooter>
					<Button variant="outline" disabled={isSubmitting} onClick={() => setIsRejecting(false)}>
						Avbryt
					</Button>
					<Button
						variant="destructive"
						disabled={isSubmitting || !reason.trim()}
						onClick={() =>
							void runOrderAction(
								() => reject({ orderId: order._id, reason }),
								"Bestillingen er avvist",
								"Kunne ikke avvise bestillingen.",
							)
						}
					>
						Avvis bestillingen
					</Button>
				</DialogFooter>
			</div>
		);
	}

	return (
		<DialogFooter className="items-center">
			{blocker && <p className="mr-auto text-sm text-muted-foreground">{blocker}</p>}
			<Button variant="outline" disabled={isSubmitting} onClick={() => setIsRejecting(true)}>
				Avvis
			</Button>
			<Button
				disabled={isSubmitting || blocker !== undefined}
				onClick={() =>
					void runOrderAction(
						() => approve({ orderId: order._id }),
						"Annonsene er publisert",
						"Kunne ikke publisere annonsene.",
					)
				}
			>
				Godkjenn og publiser
			</Button>
		</DialogFooter>
	);
}
