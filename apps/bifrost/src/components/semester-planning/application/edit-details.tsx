"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { DEGREE_TYPES, STUDY_PROGRAMS } from "@workspace/shared/constants";
import { matchRowProduct } from "@workspace/shared/products";
import { applicationEditSchema } from "@workspace/shared/semester/application";
import {
	APPLICATION_VENUES,
	ESCAPE_ANSWERS,
	ESCAPE_LABELS,
	FOOD_PURCHASER_LABELS,
	FOOD_PURCHASERS,
	VENUE_LABELS,
} from "@workspace/shared/semester/labels";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import {
	LabeledField,
	SelectField,
	SwitchField,
	TextareaField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { Pencil } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { useEventProducts } from "@/components/products/product-name";
import type { Application, ApplicationDetails } from "./model";

type Details = FunctionArgs<
	typeof api.semesterPlanning.applications.mutations.updateDetails
>["details"];

function EditDialog({
	title,
	application,
	toDetails,
	reset,
	children,
}: Readonly<{
	title: string;
	application: Application;
	toDetails: () => Details;
	reset: () => void;
	children: ReactNode;
}>) {
	const update = useMutation(api.semesterPlanning.applications.mutations.updateDetails);
	const [open, setOpen] = useState(false);
	const [error, setError] = useState<string>();
	const [pending, setPending] = useState(false);
	const products = useEventProducts();

	const save = async () => {
		setError(undefined);
		const details = toDetails();
		const checked = applicationEditSchema.safeParse({
			...application,
			...details,
			billing: details.billing,
			productId: details.productId ?? matchRowProduct(products, application)?._id,
			consent: true,
		});
		if (!checked.success) return setError(checked.error.issues[0]?.message);
		setPending(true);
		try {
			await update({ applicationId: application._id, details });
			toast.success("Søknaden er lagret.");
			setOpen(false);
		} catch (cause) {
			setError(getConvexErrorMessage(cause, "Kunne ikke lagre søknaden."));
		} finally {
			setPending(false);
		}
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				setError(undefined);
			}}
		>
			<Button
				variant="ghost"
				size="sm"
				onClick={() => {
					reset();
					setError(undefined);
					setOpen(true);
				}}
			>
				<Pencil /> Rediger
			</Button>
			<DialogContent className="sm:max-w-lg" aria-describedby={undefined}>
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
				</DialogHeader>
				<form
					className="grid gap-3.5"
					onSubmit={(event) => {
						event.preventDefault();
						void save();
					}}
				>
					{children}
					{error && <p className="text-sm text-destructive">{error}</p>}
					<DialogFooter>
						<Button type="button" variant="outline" onClick={() => setOpen(false)}>
							Avbryt
						</Button>
						<Button type="submit" disabled={pending}>
							Lagre
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}

export function EditEventInfo({ application }: Readonly<{ application: Application }>) {
	const products = useEventProducts();
	const defaultValues = {
		productId: application.productId,
		minStudents: String(application.minStudents),
		maxStudents: String(application.maxStudents),
		venue: application.venue,
		wantsToUseEscape: application.wantsToUseEscape,
		foodAndDrinks: application.foodAndDrinks,
		foodPurchasedBy: application.foodPurchasedBy,
		targetDegrees: application.targetDegrees,
		targetStudyPrograms: application.targetStudyPrograms,
		description: application.description,
		additionalInfo: application.additionalInfo ?? "",
	};
	const form = useForm({ defaultValues });
	const toDetails = (): Details => {
		const value = form.state.values;
		return {
			...value,
			minStudents: Number(value.minStudents),
			maxStudents: Number(value.maxStudents),
			additionalInfo: value.additionalInfo.trim() || null,
		};
	};

	return (
		<EditDialog
			title="Rediger søknaden"
			application={application}
			toDetails={toDetails}
			reset={() => form.reset(defaultValues)}
		>
			<form.Field name="productId">
				{(field) => {
					const value = field.state.value ?? matchRowProduct(products, application)?._id;
					const offered = products.filter(
						(product) =>
							(product.active && product.unitPriceOre !== undefined) || product._id === value,
					);
					return (
						<LabeledField field={field} label="Type">
							{(control) => (
								<OptionSelect
									{...control}
									value={value}
									options={offered.map((product) => product._id)}
									optionLabel={(id) => offered.find((product) => product._id === id)?.name}
									onChange={field.handleChange}
								/>
							)}
						</LabeledField>
					);
				}}
			</form.Field>
			<div className="grid grid-cols-2 gap-3">
				<form.Field name="minStudents">
					{(field) => <TextField field={field} label="Minst studenter" type="number" />}
				</form.Field>
				<form.Field name="maxStudents">
					{(field) => <TextField field={field} label="Flest studenter" type="number" />}
				</form.Field>
			</div>
			<div className="grid grid-cols-2 gap-3">
				<form.Field name="venue">
					{(field) => (
						<SelectField
							field={field}
							label="Sted"
							options={APPLICATION_VENUES}
							optionLabel={(option) => VENUE_LABELS[option]}
						/>
					)}
				</form.Field>
				<form.Field name="wantsToUseEscape">
					{(field) => (
						<SelectField
							field={field}
							label="Escape"
							options={ESCAPE_ANSWERS}
							optionLabel={(option) => ESCAPE_LABELS[option]}
						/>
					)}
				</form.Field>
			</div>
			<div className="grid grid-cols-2 items-end gap-3">
				<form.Field name="foodAndDrinks">
					{(field) => <SwitchField field={field} label="Mat og drikke" />}
				</form.Field>
				<form.Field name="foodPurchasedBy">
					{(field) => (
						<SelectField
							field={field}
							label="Innkjøp"
							options={FOOD_PURCHASERS}
							optionLabel={(option) => FOOD_PURCHASER_LABELS[option]}
						/>
					)}
				</form.Field>
			</div>
			<form.Field name="targetDegrees">
				{(field) => (
					<LabeledField field={field} label="Grader">
						{(control) => (
							<SearchSelect
								{...control}
								multiple
								className="w-full"
								placeholder="Alle"
								value={field.state.value}
								onChange={(ids) => field.handleChange(ids as typeof field.state.value)}
								items={DEGREE_TYPES.map((degree) => ({ id: degree, label: degree }))}
							/>
						)}
					</LabeledField>
				)}
			</form.Field>
			<form.Field name="targetStudyPrograms">
				{(field) => (
					<LabeledField field={field} label="Studieprogram">
						{(control) => (
							<SearchSelect
								{...control}
								multiple
								className="w-full"
								placeholder="Alle"
								value={field.state.value}
								onChange={(ids) => field.handleChange(ids)}
								items={STUDY_PROGRAMS.map((program) => ({ id: program, label: program }))}
							/>
						)}
					</LabeledField>
				)}
			</form.Field>
			<form.Field name="description">
				{(field) => <TextareaField field={field} label="Beskrivelse" rows={4} />}
			</form.Field>
			<form.Field name="additionalInfo">
				{(field) => <TextareaField field={field} label="Annet fra bedriften" rows={4} />}
			</form.Field>
		</EditDialog>
	);
}

export function EditContact({ application }: Readonly<{ application: Application }>) {
	const form = useForm({ defaultValues: application.contact });

	return (
		<EditDialog
			title="Rediger kontaktperson"
			application={application}
			toDetails={() => ({ contact: form.state.values })}
			reset={() => form.reset(application.contact)}
		>
			<form.Field name="name">{(field) => <TextField field={field} label="Navn" />}</form.Field>
			<form.Field name="email">
				{(field) => <TextField field={field} label="E-post" type="email" />}
			</form.Field>
			<form.Field name="phone">
				{(field) => <TextField field={field} label="Telefon" type="tel" />}
			</form.Field>
		</EditDialog>
	);
}

export function EditBilling({
	application,
	billing,
}: Readonly<{ application: Application; billing: ApplicationDetails["billing"] }>) {
	const defaultValues = {
		email: billing.email ?? "",
		address: billing.address ?? "",
		reference: billing.reference ?? "",
		ehfInvoice: application.billing.ehfInvoice ?? false,
	};
	const form = useForm({ defaultValues });
	const toDetails = (): Details => {
		const { email, address, reference, ehfInvoice } = form.state.values;
		const { addressId } = application.billing;
		const isAddressUnchanged = email === defaultValues.email && address === defaultValues.address;
		return {
			billing: {
				...(isAddressUnchanged && addressId
					? { addressId }
					: { email: email.trim() || undefined, address: address.trim() || undefined }),
				reference: reference.trim() || undefined,
				ehfInvoice,
			},
		};
	};

	return (
		<EditDialog
			title="Rediger faktura"
			application={application}
			toDetails={toDetails}
			reset={() => form.reset(defaultValues)}
		>
			<form.Field name="email">
				{(field) => <TextField field={field} label="E-post" type="email" />}
			</form.Field>
			<form.Field name="address">
				{(field) => <TextareaField field={field} label="Info" rows={4} />}
			</form.Field>
			<form.Field name="reference">
				{(field) => <TextField field={field} label="Referanse" />}
			</form.Field>
			<form.Field name="ehfInvoice">
				{(field) => <SwitchField field={field} label="EHF-faktura" />}
			</form.Field>
		</EditDialog>
	);
}
