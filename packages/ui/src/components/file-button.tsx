"use client";

import { Button } from "@workspace/ui/components/button";
import { Upload } from "lucide-react";
import { type ComponentProps, type ReactNode, useRef } from "react";

export function FileButton({
	id,
	accept,
	multiple,
	disabled,
	onSelect,
	icon = <Upload />,
	children,
	"aria-label": label,
	...props
}: Readonly<
	Omit<ComponentProps<typeof Button>, "onSelect" | "onClick" | "type"> & {
		id: string;
		accept: string;
		multiple?: boolean;
		icon?: ReactNode;
		onSelect: (...files: File[]) => void;
	}
>) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<>
			<input
				ref={input}
				id={id}
				type="file"
				accept={accept}
				multiple={multiple}
				aria-label={label}
				disabled={disabled}
				className="sr-only"
				tabIndex={-1}
				onChange={(event) => {
					const files = [...(event.target.files ?? [])];
					event.target.value = "";
					if (files.length > 0) onSelect(...files);
				}}
			/>
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={disabled}
				aria-label={label}
				onClick={() => input.current?.click()}
				{...props}
			>
				{icon} {children}
			</Button>
		</>
	);
}
