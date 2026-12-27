"use client";

import { invoiceBilling } from "@workspace/shared/semester/billing";
import type { ReactNode } from "react";
import { EditBilling, EditContact } from "./edit-details";
import type { Application, ApplicationDetails } from "./model";
import { CardSection, DetailList } from "./section";

export function ContactCard({ application }: Readonly<{ application: Application }>) {
	const { contact } = application;
	const items: [string, ReactNode][] = [
		["Navn", contact.name],
		[
			"E-post",
			<a key="email" href={`mailto:${contact.email}`} className="hover:underline">
				{contact.email}
			</a>,
		],
		[
			"Telefon",
			<a key="phone" href={`tel:${contact.phone.replace(/\s/g, "")}`} className="hover:underline">
				{contact.phone}
			</a>,
		],
	];
	return (
		<CardSection title="Kontaktperson" aside={<EditContact application={application} />}>
			<DetailList items={items} />
		</CardSection>
	);
}

export function BillingCard({
	application,
	companyBilling,
}: Readonly<{
	application: Application;
	companyBilling: ApplicationDetails["companyBilling"];
}>) {
	const billing = invoiceBilling(application.billing, companyBilling) ?? {};
	const items: [string, ReactNode][] = [];
	if (billing.email) {
		items.push([
			"E-post",
			<a key="email" href={`mailto:${billing.email}`} className="hover:underline">
				{billing.email}
			</a>,
		]);
	}
	if (billing.address) {
		items.push([
			"Info",
			<span key="address" className="whitespace-pre-line">
				{billing.address}
			</span>,
		]);
	}
	if (billing.reference) items.push(["Referanse", billing.reference]);
	if (application.billing.ehfInvoice) items.push(["EHF-faktura", "Ja"]);

	return (
		<CardSection
			title="Faktura"
			aside={<EditBilling application={application} billing={billing} />}
		>
			{items.length > 0 ? (
				<DetailList items={items} />
			) : (
				<p className="text-muted-foreground">Bedriften oppga ingen fakturadetaljer.</p>
			)}
		</CardSection>
	);
}
