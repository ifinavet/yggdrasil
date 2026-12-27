import type { NewCompany } from "@workspace/shared/job-listing-orders";
import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { Input } from "@workspace/ui/components/input";
import { RichTextEditor } from "@workspace/ui/components/rich-text-editor";
import { type ReactNode, useState } from "react";
import { companyCopy } from "@/lib/job-listing-order/copy";
import { FormRow } from "./form-row";
import { LogoUploadField } from "./logo-upload";

type TextField = Readonly<{
	state: { value: string; meta: { errors: readonly unknown[] } };
	handleBlur: () => void;
	handleChange: (value: string) => void;
}>;

export function NewCompanyFields({
	id,
	orgNumber,
	registryName,
	renderField,
}: Readonly<{
	id: string;
	orgNumber: string;
	registryName: string;
	renderField: (name: keyof NewCompany, render: (field: TextField) => ReactNode) => ReactNode;
}>) {
	const [logoPreview, setLogoPreview] = useState<string>();

	return (
		<div className="flex flex-col gap-5 rounded-xl border bg-card p-5">
			<div className="grid gap-5 sm:grid-cols-2">
				<ReadOnlyValue label={companyCopy.registryName} value={registryName} />
				<ReadOnlyValue label={companyCopy.orgNumber} value={formatOrgNumber(orgNumber)} />
			</div>
			{renderField("displayName", (field) => (
				<FormRow
					label={companyCopy.displayName}
					htmlFor={`${id}-name`}
					errors={field.state.meta.errors}
				>
					<Input
						id={`${id}-name`}
						value={field.state.value}
						aria-invalid={field.state.meta.errors.length > 0}
						onBlur={field.handleBlur}
						onChange={(event) => field.handleChange(event.target.value)}
					/>
				</FormRow>
			))}
			{renderField("description", (field) => (
				<FormRow
					label={companyCopy.description}
					htmlFor={`${id}-description`}
					errors={field.state.meta.errors}
				>
					<RichTextEditor
						id={`${id}-description`}
						value={field.state.value}
						invalid={field.state.meta.errors.length > 0}
						onBlur={field.handleBlur}
						onChange={field.handleChange}
					/>
				</FormRow>
			))}
			{renderField("logo", (field) => (
				<FormRow label={companyCopy.logo} htmlFor={`${id}-logo`} errors={field.state.meta.errors}>
					<LogoUploadField
						id={`${id}-logo`}
						previewUrl={logoPreview}
						name={registryName}
						hasLogo={field.state.value !== ""}
						invalid={field.state.meta.errors.length > 0}
						onUploaded={(uploaded) => {
							field.handleChange(uploaded.storageId);
							setLogoPreview(uploaded.previewUrl);
						}}
					/>
				</FormRow>
			))}
		</div>
	);
}

function ReadOnlyValue({ label, value }: Readonly<{ label: string; value: string }>) {
	return (
		<div className="flex flex-col gap-1">
			<span className="text-sm text-muted-foreground">{label}</span>
			<span className="font-medium">{value}</span>
		</div>
	);
}
