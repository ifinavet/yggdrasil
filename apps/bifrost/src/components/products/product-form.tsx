"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import {
	formatNokFromOre,
	PRODUCT_CATEGORIES,
	PRODUCT_CATEGORY_LABELS,
} from "@workspace/shared/products";
import { Button } from "@workspace/ui/components/button";
import {
	type FormField,
	FormFieldError,
	isFieldInvalid,
	LabeledField,
	SelectField,
	TextareaField,
	TextField,
} from "@workspace/ui/components/form-fields";
import { Input } from "@workspace/ui/components/input";
import { Note } from "@workspace/ui/components/note";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { AffixInput } from "@workspace/ui/components/products/affix-input";
import { Heading } from "@workspace/ui/components/title";
import { Plus, X } from "lucide-react";
import type { ReactNode } from "react";
import { DETAIL_COLUMNS } from "../common/layout-classes";
import {
	buildEmptyTierValues,
	calculateGrossOre,
	calculateListingOre,
	type ProductFormValues,
	validateProductForm,
} from "./product-form-values";
import { OfferPreviewPanel } from "./product-panels";

const TIER_HEAD = "pb-1.5 text-left font-medium text-caption text-muted-foreground";

function buildInputProps(field: FormField<string>) {
	return {
		name: field.name,
		value: field.state.value,
		onChange: (event: { target: { value: string } }) => field.handleChange(event.target.value),
		onBlur: field.handleBlur,
	};
}

function AmountField({
	field,
	label,
	description,
	affix,
	inputMode = "decimal",
}: Readonly<{
	field: FormField<string>;
	label: string;
	description?: string;
	affix: string;
	inputMode?: "decimal" | "numeric";
}>) {
	return (
		<LabeledField field={field} label={label} description={description}>
			{(control) => (
				<AffixInput affix={affix} inputMode={inputMode} {...buildInputProps(field)} {...control} />
			)}
		</LabeledField>
	);
}

function formatOptionalKroner(ore: number | undefined) {
	return ore === undefined ? "" : formatNokFromOre(ore);
}

export default function ProductForm({
	title,
	badge,
	actions,
	defaultValues,
	submitLabel,
	priceNote,
	statusPanel,
	aside,
	onSubmit,
}: Readonly<{
	title: string;
	badge?: ReactNode;
	actions?: ReactNode;
	defaultValues: ProductFormValues;
	submitLabel: string;
	priceNote?: string | null;
	statusPanel?: ReactNode;
	aside?: ReactNode;
	onSubmit: (values: ProductFormValues) => Promise<unknown>;
}>) {
	const form = useForm({
		defaultValues,
		validators: { onSubmit: ({ value }) => validateProductForm(value) },
		onSubmit: ({ value }) => onSubmit(value),
	});
	const values = useSelector(form.store, (state) => state.values);

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<div className="mb-5 flex flex-wrap items-center gap-3">
				<Heading as="h1">{title}</Heading>
				{badge}
				<div className="ml-auto flex gap-2">
					{actions}
					<form.Subscribe selector={(state) => state.isSubmitting}>
						{(isSubmitting) => (
							<Button type="submit" disabled={isSubmitting}>
								{isSubmitting ? "Jobber..." : submitLabel}
							</Button>
						)}
					</form.Subscribe>
				</div>
			</div>

			<div className={DETAIL_COLUMNS}>
				<div className="flex min-w-0 flex-col gap-4">
					<Panel>
						<PanelBody className="flex flex-col gap-4">
							<div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
								<form.Field name="name">
									{(field) => <TextField field={field} label="Navn" />}
								</form.Field>
								<form.Field name="category">
									{(field) => (
										<SelectField
											field={field}
											label="Kategori"
											options={PRODUCT_CATEGORIES}
											optionLabel={(category) => PRODUCT_CATEGORY_LABELS[category]}
										/>
									)}
								</form.Field>
							</div>
							<form.Field name="shortDescription">
								{(field) => <TextField field={field} label="Kort beskrivelse" />}
							</form.Field>
							<form.Field name="longDescription">
								{(field) => (
									<TextareaField
										field={field}
										label="Lang beskrivelse"
										description="Vises på ifinavet.no/bedrifter. Tom linje gir nytt avsnitt."
										rows={5}
									/>
								)}
							</form.Field>
						</PanelBody>
					</Panel>

					<form.Subscribe selector={(state) => state.values.category}>
						{(category) =>
							category === "job_listing" ? (
								<form.Field name="volumeTiers" mode="array">
									{(tiersField) => (
										<Panel
											title="Mengderabatter"
											aside={
												<Button
													type="button"
													variant="ghost"
													size="sm"
													onClick={() => tiersField.pushValue(buildEmptyTierValues())}
												>
													<Plus /> Legg til trinn
												</Button>
											}
										>
											<PanelBody className="flex flex-col gap-4">
												<table className="-mx-2 w-[calc(100%+1rem)] border-separate border-spacing-x-2 border-spacing-y-1.5 text-sm">
													<thead>
														<tr>
															<th className={TIER_HEAD}>Antall annonser</th>
															<th className={TIER_HEAD}>Totalpris eks. mva.</th>
															<th className={TIER_HEAD}>Per annonse</th>
															<th className="w-9" />
														</tr>
													</thead>
													<tbody>
														{tiersField.state.value.map((tier, index) => (
															<tr key={tier.key}>
																<td>
																	<form.Field name={`volumeTiers[${index}].quantity`}>
																		{(field) => (
																			<Input
																				inputMode="numeric"
																				className="tabular-nums"
																				aria-label="Antall annonser"
																				aria-invalid={isFieldInvalid(field)}
																				{...buildInputProps(field)}
																			/>
																		)}
																	</form.Field>
																</td>
																<td>
																	<form.Field name={`volumeTiers[${index}].totalPrice`}>
																		{(field) => (
																			<AffixInput
																				affix="kr"
																				inputMode="decimal"
																				aria-label="Totalpris eks. mva."
																				aria-invalid={isFieldInvalid(field)}
																				{...buildInputProps(field)}
																			/>
																		)}
																	</form.Field>
																</td>
																<td className="text-muted-foreground tabular-nums">
																	{formatOptionalKroner(calculateListingOre(tier))}
																</td>
																<td>
																	<Button
																		type="button"
																		variant="ghost"
																		size="icon"
																		aria-label="Fjern trinn"
																		onClick={() => tiersField.removeValue(index)}
																	>
																		<X />
																	</Button>
																</td>
															</tr>
														))}
													</tbody>
												</table>
												<FormFieldError field={tiersField} />
												<div className="grid gap-4 sm:grid-cols-2">
													<form.Field name="startupPrice">
														{(field) => (
															<AmountField
																field={field}
																label="Pris for oppstartsbedrifter"
																description="Per annonse, uansett antall."
																affix="kr"
															/>
														)}
													</form.Field>
													<form.Field name="vatRate">
														{(field) => (
															<AmountField
																field={field}
																label="Mva"
																affix="%"
																inputMode="numeric"
															/>
														)}
													</form.Field>
												</div>
												<Note>Trinnene regnes per bedrift per semester.</Note>
											</PanelBody>
										</Panel>
									)}
								</form.Field>
							) : (
								<Panel title="Pris og kapasitet">
									<PanelBody className="flex flex-col gap-4">
										<div className="grid gap-4 sm:grid-cols-3">
											<form.Field name="unitPrice">
												{(field) => <AmountField field={field} label="Pris eks. mva." affix="kr" />}
											</form.Field>
											<form.Field name="vatRate">
												{(field) => (
													<AmountField field={field} label="Mva" affix="%" inputMode="numeric" />
												)}
											</form.Field>
											<form.Field name="maxStudents">
												{(field) => (
													<TextField
														field={field}
														label="Maks studenter"
														inputMode="numeric"
														className="tabular-nums"
													/>
												)}
											</form.Field>
										</div>
										<form.Subscribe selector={(state) => calculateGrossOre(state.values)}>
											{(includesVat) =>
												includesVat !== undefined && (
													<Note>
														Bedriften betaler{" "}
														<strong className="tabular-nums">
															{formatNokFromOre(includesVat)}
														</strong>{" "}
														inkl. mva.{priceNote && ` ${priceNote}`}
													</Note>
												)
											}
										</form.Subscribe>
									</PanelBody>
								</Panel>
							)
						}
					</form.Subscribe>

					{statusPanel}
				</div>

				<div className="flex min-w-0 flex-col gap-4">
					<OfferPreviewPanel values={values} />
					{aside}
				</div>
			</div>
		</form>
	);
}
