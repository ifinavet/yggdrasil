"use client";

import { type ReactNode, useState } from "react";
import { BillingForm, ContactForm, EditButton } from "./edit-details";
import type { Application, ApplicationDetails } from "./model";
import { CardSection, DetailList } from "./section";

export function ContactCard({ application }: Readonly<{ application: Application }>) {
	const { contact } = application;
	const [isEditing, setIsEditing] = useState(false);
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
		<CardSection
			title="Kontaktperson"
			aside={<EditButton isEditing={isEditing} onEditingChange={setIsEditing} />}
		>
			{isEditing ? (
				<ContactForm application={application} onClose={() => setIsEditing(false)} />
			) : (
				<DetailList items={items} />
			)}
		</CardSection>
	);
}

export function BillingCard({
	application,
	billing,
}: Readonly<{
	application: Application;
	billing: ApplicationDetails["billing"];
}>) {
	const [isEditing, setIsEditing] = useState(false);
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

	const details =
		items.length > 0 ? (
			<DetailList items={items} />
		) : (
			<p className="text-muted-foreground">Bedriften oppga ingen fakturadetaljer.</p>
		);

	return (
		<CardSection
			title="Faktura"
			aside={<EditButton isEditing={isEditing} onEditingChange={setIsEditing} />}
		>
			{isEditing ? (
				<BillingForm
					application={application}
					billing={billing}
					onClose={() => setIsEditing(false)}
				/>
			) : (
				details
			)}
		</CardSection>
	);
}
