import { Note } from "@workspace/ui/components/note";
import { type ReactNode, useState } from "react";
import { companyErrorMessage } from "@/lib/company-error-message";

export function useCompanySubmit<T>(send: (value: T) => Promise<unknown>) {
	const [serverError, setServerError] = useState<string>();

	const onSubmit = async ({ value }: { value: T }) => {
		setServerError(undefined);
		try {
			await send(value);
		} catch (error) {
			setServerError(companyErrorMessage(error));
		}
	};

	return { serverError, onSubmit, clearServerError: () => setServerError(undefined) };
}

export function CompanyForm({
	submit,
	className,
	children,
}: Readonly<{ submit: () => Promise<void>; className?: string; children: ReactNode }>) {
	return (
		<form
			noValidate
			className={className}
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			{children}
		</form>
	);
}

export function ServerError({
	message,
	className,
}: Readonly<{ message: string | undefined; className?: string }>) {
	if (!message) return null;
	return (
		<Note tone="bad" role="alert" className={className}>
			{message}
		</Note>
	);
}
