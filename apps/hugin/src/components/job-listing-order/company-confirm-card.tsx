import type { api } from "@workspace/backend/convex/api";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import { FieldError, FieldLabel } from "@workspace/ui/components/field";
import { type FormField, LabeledField, TextField } from "@workspace/ui/components/form-fields";
import { Note } from "@workspace/ui/components/note";
import { RadioGroup, RadioGroupItem } from "@workspace/ui/components/radio-group";
import { RichTextEditor } from "@workspace/ui/components/rich-text-editor";
import { SafeHtml } from "@workspace/ui/components/safe-html";
import type { FunctionReturnType } from "convex/server";
import { CircleCheck, Pencil } from "lucide-react";
import { type ReactNode, useState } from "react";
import { formatErrorText } from "@/components/input-cards/question-block";
import { type CompanyReview, findCompanyChangeErrors } from "@/lib/company-changes";
import { companyCopy } from "@/lib/job-listing-order/copy";
import { LogoPreview, useLogoUpload } from "./logo-upload";

export type CompanyCard = NonNullable<
	FunctionReturnType<typeof api.jobListingOrders.form.companyCard>
>;

type ReviewFields = Readonly<{
	id: string;
	card: CompanyCard;
	answer: FormField<CompanyReview["companyCorrect"]>;
	changes: FormField<
		CompanyReview["companyChanges"],
		(current: CompanyReview["companyChanges"]) => CompanyReview["companyChanges"]
	>;
	renderField: (
		name: "displayName" | "description",
		render: (field: FormField<string>) => ReactNode,
	) => ReactNode;
	onSaved: () => void;
}>;

export function CompanyConfirmCard(props: ReviewFields) {
	const { id, card, answer, changes, onSaved } = props;
	const [hasSavedChanges, setHasSavedChanges] = useState(false);

	const answerNo = () => {
		setHasSavedChanges(false);
		if (answer.state.value !== "no") {
			changes.handleChange((current) =>
				current.displayName || current.description
					? current
					: { ...current, displayName: card.name, description: card.description },
			);
		}
		answer.handleChange("no");
	};

	const logo = useLogoUpload((uploaded) => {
		answerNo();
		changes.handleChange((current) => ({ ...current, logo: uploaded }));
	});

	return (
		<Box className="flex flex-col gap-5 rounded-xl p-5">
			<div className="flex items-start gap-4">
				<div className="relative flex-none">
					{changes.state.value.logo ? (
						<LogoPreview logo={changes.state.value.logo} name={card.name} />
					) : (
						<CompanyLogo name={card.name} url={card.logoUrl} size="lg" />
					)}
					<Button
						type="button"
						size="icon"
						variant="outline"
						aria-label={companyCopy.editLogo}
						disabled={logo.isUploading}
						onClick={logo.open}
						className="absolute -right-2 -bottom-2 size-7 rounded-full"
					>
						<Pencil className="size-3.5" />
					</Button>
					{logo.fileInput}
				</div>
				<span className="min-w-0 text-lg font-semibold">{card.name}</span>
			</div>
			{logo.isUploading && (
				<span className="text-sm text-muted-foreground">{companyCopy.logoUploading}</span>
			)}
			{logo.error && <FieldError>{logo.error}</FieldError>}
			<SafeHtml html={card.description} className="prose prose-sm dark:prose-invert max-w-none" />
			<div className="flex flex-col gap-2">
				<FieldLabel id={`${id}-correct`}>{companyCopy.correctQuestion}</FieldLabel>
				<RadioGroup
					aria-labelledby={`${id}-correct`}
					aria-invalid={answer.state.meta.errors.length > 0}
					value={answer.state.value}
					onValueChange={(value) => {
						if (value === "no") answerNo();
						else answer.handleChange("yes");
					}}
					className="flex gap-6"
				>
					{(["yes", "no"] as const).map((option) => (
						<label
							key={option}
							className="flex items-center gap-2 text-sm"
							htmlFor={`${id}-${option}`}
						>
							<RadioGroupItem id={`${id}-${option}`} value={option} />
							{companyCopy[option]}
						</label>
					))}
				</RadioGroup>
				<FieldError>{formatErrorText(answer.state.meta.errors)}</FieldError>
			</div>
			{answer.state.value === "no" &&
				(hasSavedChanges ? (
					<SavedChanges onEdit={() => setHasSavedChanges(false)} />
				) : (
					<CompanyChangeFields
						{...props}
						onSaved={() => {
							setHasSavedChanges(true);
							requestAnimationFrame(onSaved);
						}}
					/>
				))}
		</Box>
	);
}

function SavedChanges({ onEdit }: Readonly<{ onEdit: () => void }>) {
	return (
		<Note role="status" icon={<CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0" />}>
			<div className="flex items-start gap-3">
				<div className="flex min-w-0 flex-1 flex-col gap-1">
					<span className="font-medium">{companyCopy.changesSaved}</span>
					<span>{companyCopy.changesSavedHint}</span>
				</div>
				<Button type="button" variant="outline" size="sm" onClick={onEdit}>
					{companyCopy.editChanges}
				</Button>
			</div>
		</Note>
	);
}

function CompanyChangeFields({ card, changes, renderField, onSaved }: ReviewFields) {
	const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});

	const save = () => {
		const errors = findCompanyChangeErrors(
			{ companyCorrect: "no", companyChanges: changes.state.value },
			card,
		);
		setSaveErrors(errors);
		if (Object.keys(errors).length === 0) onSaved();
	};

	const buildCheckedField = (field: FormField<string>): FormField<string> => {
		const saveError = saveErrors[field.name];
		return {
			name: field.name,
			state: saveError
				? {
						value: field.state.value,
						meta: { isTouched: true, isValid: false, errors: [saveError] },
					}
				: field.state,
			handleBlur: field.handleBlur,
			handleChange: (value) => {
				setSaveErrors({});
				field.handleChange(value);
			},
		};
	};
	const changesError = saveErrors[changes.name];

	return (
		<Box tone="plain" className="flex flex-col gap-5 p-4">
			<div className="flex flex-col gap-1">
				<span className="font-semibold">{companyCopy.changesLegend}</span>
				<span className="text-sm text-muted-foreground">{companyCopy.changesHint}</span>
			</div>
			{renderField("displayName", (field) => (
				<TextField field={buildCheckedField(field)} label={companyCopy.displayName} />
			))}
			{renderField("description", (field) => {
				const checked = buildCheckedField(field);
				return (
					<LabeledField field={checked} label={companyCopy.description}>
						{({ id, "aria-invalid": invalid }) => (
							<RichTextEditor
								id={id}
								value={checked.state.value}
								invalid={invalid}
								onBlur={checked.handleBlur}
								onChange={checked.handleChange}
							/>
						)}
					</LabeledField>
				);
			})}
			<FieldError>{changesError ?? formatErrorText(changes.state.meta.errors)}</FieldError>
			<Button type="button" className="w-fit" onClick={save}>
				{companyCopy.saveChanges}
			</Button>
		</Box>
	);
}
