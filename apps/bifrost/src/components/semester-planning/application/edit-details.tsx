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
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import {
	LabeledField,
	SelectField,
	SwitchField,
	TextareaField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useInlineRegion } from "@workspace/ui/hooks/use-inline-region";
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

type EditFormProps = Readonly<{ application: Application; onClose: () => void }>;

export function EditButton({
	isEditing,
	onEditingChange,
}: Readonly<{ isEditing: boolean; onEditingChange: (isEditing: boolean) => void }>) {
	return (
		<Button
			variant="ghost"
			size="sm"
			aria-expanded={isEditing}
			onClick={() => onEditingChange(true)}
		>
			<Pencil /> Rediger
		</Button>
	);
}

function EditForm({
	title,
	application,
	toDetails,
	onClose,
	children,
}: EditFormProps & Readonly<{ title: string; toDetails: () => Details; children: ReactNode }>) {
	const update = useMutation(api.semesterPlanning.applications.mutations.updateDetails);
	const [issue, setIssue] = useState<string>();
	const { error, isPending, run, clearError } = useAsyncAction();
	const products = useEventProducts();
	const close = () => {
		if (!isPending) onClose();
	};
	const form = useInlineRegion<HTMLFormElement>(close);

	const save = async () => {
		clearError();
		const details = toDetails();
		const checked = applicationEditSchema.safeParse({
			...application,
			...details,
			billing: details.billing,
			productId: details.productId ?? matchRowProduct(products, application)?._id,
			consent: true,
		});
		setIssue(checked.error?.issues[0]?.message);
		if (!checked.success) return;
		await run(
			() => update({ applicationId: application._id, details }),
			() => {
				toast.success("Søknaden er lagret.");
				onClose();
			},
			"Kunne ikke lagre søknaden.",
		);
	};

	return (
		<form
			ref={form}
			noValidate
			aria-label={title}
			className="grid gap-3.5"
			onSubmit={(event) => {
				event.preventDefault();
				void save();
			}}
		>
			{children}
			<FieldError>{issue ?? error}</FieldError>
			<div className="flex flex-wrap justify-end gap-2">
				<Button type="button" variant="outline" disabled={isPending} onClick={close}>
					Avbryt
				</Button>
				<Button type="submit" disabled={isPending}>
					Lagre
				</Button>
			</div>
		</form>
	);
}

export function EventInfoForm({ application, onClose }: EditFormProps) {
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
		<EditForm
			title="Rediger søknaden"
			application={application}
			toDetails={toDetails}
			onClose={onClose}
		>
			<form.Field name="productId">
				{(field) => {
					const value = field.state.value ?? matchRowProduct(products, application)?._id;
					const selectableProducts = products.filter(
						(product) =>
							(product.active && product.unitPriceOre !== undefined) || product._id === value,
					);
					return (
						<LabeledField field={field} label="Type">
							{(control) => (
								<OptionSelect
									{...control}
									value={value}
									options={selectableProducts.map((product) => product._id)}
									optionLabel={(id) =>
										selectableProducts.find((product) => product._id === id)?.name
									}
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
		</EditForm>
	);
}

export function ContactForm({ application, onClose }: EditFormProps) {
	const form = useForm({ defaultValues: application.contact });

	return (
		<EditForm
			title="Rediger kontaktperson"
			application={application}
			toDetails={() => ({ contact: form.state.values })}
			onClose={onClose}
		>
			<form.Field name="name">{(field) => <TextField field={field} label="Navn" />}</form.Field>
			<form.Field name="email">
				{(field) => <TextField field={field} label="E-post" type="email" />}
			</form.Field>
			<form.Field name="phone">
				{(field) => <TextField field={field} label="Telefon" type="tel" />}
			</form.Field>
		</EditForm>
	);
}

export function BillingForm({
	application,
	billing,
	onClose,
}: EditFormProps & Readonly<{ billing: ApplicationDetails["billing"] }>) {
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
		<EditForm
			title="Rediger faktura"
			application={application}
			toDetails={toDetails}
			onClose={onClose}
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
		</EditForm>
	);
}
