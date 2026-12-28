import { Checkbox } from "@workspace/ui/components/checkbox";
import { cn } from "@workspace/ui/lib/utils";
import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

export const ERROR_TEXT = "text-[color-mix(in_oklab,var(--destructive)_82%,var(--foreground))]";
export function ErrorLine({ id, children }: Readonly<{ id?: string; children: ReactNode }>) {
	return (
		<p
			id={id}
			className={cn("m-0 mt-2 flex items-start gap-1.5 text-[13px] font-semibold", ERROR_TEXT)}
		>
			<CircleAlert aria-hidden className="mt-px size-3.5 flex-none" strokeWidth={2.4} />
			<span>{children}</span>
		</p>
	);
}

export function CheckboxLine({
	id,
	checked,
	onChange,
	error,
	errorId,
	required,
	children,
}: Readonly<{
	id: string;
	checked: boolean;
	onChange: (checked: boolean) => void;
	error?: string;
	errorId?: string;
	required?: boolean;
	children: ReactNode;
}>) {
	return (
		<>
			<div className="flex items-start gap-3">
				<Checkbox
					id={id}
					checked={checked}
					onCheckedChange={(next) => onChange(next === true)}
					aria-invalid={Boolean(error) || undefined}
					aria-required={required || undefined}
					aria-describedby={error ? errorId : undefined}
					className="mt-px size-5 rounded-md border-[1.5px] border-ring bg-card"
				/>
				<p className="m-0 text-[14px] leading-[1.45]">{children}</p>
			</div>
			{error && <ErrorLine id={errorId}>{error}</ErrorLine>}
		</>
	);
}

export const linkClass = "text-primary underline underline-offset-[3px]";
