"use client";

import { Button } from "@workspace/ui/components/button";
import { Upload } from "lucide-react";
import { type ReactNode, useRef } from "react";

export function FileButton({
	id,
	accept,
	disabled,
	onSelect,
	children,
}: Readonly<{
	id: string;
	accept: string;
	disabled?: boolean;
	onSelect: (file: File) => void;
	children: ReactNode;
}>) {
	const input = useRef<HTMLInputElement>(null);
	return (
		<>
			<input
				ref={input}
				id={id}
				type="file"
				accept={accept}
				disabled={disabled}
				className="sr-only"
				tabIndex={-1}
				onChange={(event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) onSelect(file);
				}}
			/>
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={disabled}
				onClick={() => input.current?.click()}
			>
				<Upload /> {children}
			</Button>
		</>
	);
}
