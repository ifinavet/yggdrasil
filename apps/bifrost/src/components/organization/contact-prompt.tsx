"use client";

import { useForm } from "@tanstack/react-form";
import { useConvexAuth } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import type { ContactField } from "@workspace/shared/organization/contact";
import { DAY_MS } from "@workspace/shared/time";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { TextField } from "@workspace/ui/components/form-fields";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { type MouseEvent, useId, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { CONTACT_INPUTS, CONTACT_LABELS, contactIssue } from "./internals/members";

type MissingContact = FunctionReturnType<typeof api.users.organization.contactPrompt.missing>;

const SKIP_MS = 7 * DAY_MS;
const EMPTY: Record<ContactField, string> = {
	phone: "",
	birthDate: "",
	privateEmail: "",
	cardNumber: "",
};
const AUTOFILL: Record<ContactField, string> = {
	phone: "tel",
	birthDate: "bday",
	privateEmail: "email",
	cardNumber: "off",
};

export function ContactPrompt({ initial }: Readonly<{ initial: MissingContact }>) {
	const { isAuthenticated } = useConvexAuth();
	const live = useQuery(
		api.users.organization.contactPrompt.missing,
		isAuthenticated ? {} : "skip",
	);
	const missing = live === undefined ? initial : live;
	const [openedAt] = useState(Date.now);

	if (!missing || (missing.skippedAt && openedAt < missing.skippedAt + SKIP_MS)) return null;
	return <ContactForm memberId={missing.memberId} fields={missing.fields} />;
}

function ContactForm({
	memberId,
	fields,
}: Readonly<Pick<NonNullable<MissingContact>, "memberId" | "fields">>) {
	const headingId = useId();
	const [expanded, setExpanded] = useState(false);
	const save = useMutation(api.users.organization.contact.save);
	const skip = useMutation(api.users.organization.contactPrompt.skip).withOptimisticUpdate(
		(store) => {
			const current = store.getQuery(api.users.organization.contactPrompt.missing, {});
			if (current)
				store.setQuery(
					api.users.organization.contactPrompt.missing,
					{},
					{ ...current, skippedAt: Date.now() },
				);
		},
	);

	const form = useForm({
		defaultValues: EMPTY,
		validators: {
			onSubmit: ({ value }) =>
				fields.some((field) => value[field].trim())
					? undefined
					: "Fyll inn minst ett felt, eller velg «Ikke nå».",
		},
		onSubmit: async ({ value }) => {
			const filled = fields.filter((field) => value[field].trim());
			try {
				await Promise.all(filled.map((field) => save({ memberId, field, value: value[field] })));
				if (filled.length === fields.length) {
					toast.success("Takk! Kontaktinfoen din er komplett.");
					return;
				}
				await skip({});
				toast.success("Lagret. Bifrost spør om resten om en uke.");
			} catch (error) {
				toast.error("Kunne ikke lagre alt", {
					description: convexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});

	const expand = ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
		const { form } = currentTarget;
		flushSync(() => setExpanded(true));
		form?.querySelector("input")?.focus();
	};

	return (
		<Box
			as="section"
			aria-labelledby={headingId}
			className="p-4 shadow-sm max-sm:in-[body:has([data-guide-hint])]:hidden"
		>
			<form
				noValidate
				className="grid gap-4"
				onSubmit={(event) => {
					event.preventDefault();
					void form.handleSubmit();
				}}
			>
				<div className="grid gap-1">
					<h2 id={headingId} className="font-semibold">
						Bifrost mangler kontaktinfo om deg
					</h2>
					<p className="text-sm text-pretty text-muted-foreground">
						Fyll inn det du har nå. Andre interne ser det under{" "}
						<Link href="/organization" className="underline underline-offset-4">
							Organisasjon
						</Link>
						.
					</p>
				</div>
				<div
					className={cn(
						"grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-4",
						!expanded && "max-sm:hidden",
					)}
				>
					{fields.map((name) => (
						<form.Field
							key={name}
							name={name}
							validators={{ onSubmit: ({ value }) => contactIssue(name, value) }}
						>
							{(field) => (
								<TextField
									field={field}
									label={CONTACT_LABELS[name]}
									{...CONTACT_INPUTS[name]}
									autoComplete={AUTOFILL[name]}
									spellCheck={false}
									className="max-sm:h-11"
								/>
							)}
						</form.Field>
					))}
				</div>
				<form.Subscribe selector={({ errorMap }) => errorMap.onSubmit}>
					{(error) => typeof error === "string" && <FieldError>{error}</FieldError>}
				</form.Subscribe>
				<div className="flex gap-2">
					{!expanded && (
						<Button type="button" className="h-11 flex-1 sm:hidden" onClick={expand}>
							Fyll inn
						</Button>
					)}
					<form.Subscribe selector={({ isSubmitting }) => isSubmitting}>
						{(isSubmitting) => (
							<Button
								type="submit"
								className={cn("max-sm:h-11 max-sm:flex-1", !expanded && "max-sm:hidden")}
								disabled={isSubmitting}
							>
								Lagre
							</Button>
						)}
					</form.Subscribe>
					<Button
						type="button"
						variant="outline"
						className="max-sm:h-11 max-sm:flex-1"
						onClick={() => {
							void skip({});
							toast("Greit. Bifrost spør igjen om en uke.");
						}}
					>
						Ikke nå
					</Button>
				</div>
			</form>
		</Box>
	);
}
