import type { NewCompany } from "@workspace/shared/job-listing-orders";
import { formatOrgNumber } from "@workspace/shared/semester/org-number";
import { Box } from "@workspace/ui/components/box";
import { type FormField, LabeledField, TextField } from "@workspace/ui/components/form-fields";
import { RichTextEditor } from "@workspace/ui/components/rich-text-editor";
import type { ReactNode } from "react";
import { companyCopy } from "@/lib/job-listing-order/copy";
import { LogoUploadField } from "./logo-upload";

export function NewCompanyFields({
	orgNumber,
	registryName,
	renderField,
}: Readonly<{
	orgNumber: string;
	registryName: string;
	renderField: (
		name: keyof NewCompany,
		render: (field: FormField<string>) => ReactNode,
	) => ReactNode;
}>) {
	return (
		<Box className="flex flex-col gap-5 rounded-xl p-5">
			<div className="grid gap-5 sm:grid-cols-2">
				<ReadOnlyValue label={companyCopy.registryName} value={registryName} />
				<ReadOnlyValue label={companyCopy.orgNumber} value={formatOrgNumber(orgNumber)} />
			</div>
			{renderField("displayName", (field) => (
				<TextField field={field} label={companyCopy.displayName} />
			))}
			{renderField("description", (field) => (
				<LabeledField field={field} label={companyCopy.description}>
					{({ id, "aria-invalid": invalid }) => (
						<RichTextEditor
							id={id}
							value={field.state.value}
							invalid={invalid}
							onBlur={field.handleBlur}
							onChange={field.handleChange}
						/>
					)}
				</LabeledField>
			))}
			{renderField("logo", (field) => (
				<LabeledField field={field} label={companyCopy.logo}>
					{({ id, "aria-invalid": invalid }) => (
						<LogoUploadField
							id={id}
							logo={field.state.value}
							name={registryName}
							invalid={invalid}
							onUploaded={field.handleChange}
						/>
					)}
				</LabeledField>
			))}
		</Box>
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
