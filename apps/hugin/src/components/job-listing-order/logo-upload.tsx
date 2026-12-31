"use client";

import { api } from "@workspace/backend/convex/api";
import { LOGO_ACCEPT, LOGO_MESSAGES } from "@workspace/shared/logo";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { formatLogoUploadError, uploadLogo } from "@workspace/ui/lib/logo-upload";
import { useMutation, useQuery } from "convex/react";
import Image from "next/image";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { companyCopy } from "@/lib/job-listing-order/copy";

export function useLogoUpload(onUploaded: (logo: string) => void) {
	const generateUploadUrl = useMutation(api.jobListingOrders.form.generateLogoUploadUrl);
	const input = useRef<HTMLInputElement>(null);
	const isMounted = useRef(false);
	const [isUploading, setIsUploading] = useState(false);
	const [error, setError] = useState<string>();

	useEffect(() => {
		isMounted.current = true;
		return () => {
			isMounted.current = false;
		};
	}, []);

	const upload = async (file: File) => {
		setError(undefined);
		setIsUploading(true);
		try {
			const logo = await uploadLogo(file, generateUploadUrl);
			if (isMounted.current) onUploaded(logo);
		} catch (uploadError) {
			setError(formatLogoUploadError(uploadError));
		} finally {
			setIsUploading(false);
		}
	};

	const onChange = (event: ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		event.target.value = "";
		if (file) void upload(file);
	};

	const fileInput = (
		<input
			ref={input}
			type="file"
			accept={LOGO_ACCEPT}
			className="sr-only"
			tabIndex={-1}
			onChange={onChange}
		/>
	);

	return { open: () => input.current?.click(), isUploading, error, fileInput };
}

export function LogoPreview({ logo, name }: Readonly<{ logo: string; name: string }>) {
	const url = useQuery(api.jobListingOrders.form.uploadedLogoUrl, logo ? { logo } : "skip");
	return (
		<span className="inline-grid size-16 flex-none place-items-center overflow-hidden rounded-lg border bg-white">
			{url ? (
				<Image
					unoptimized
					src={url}
					alt={name}
					width={64}
					height={64}
					className="size-full object-contain p-1.5"
				/>
			) : (
				<span className="size-full bg-muted" />
			)}
		</span>
	);
}

function formatUploadButtonLabel(isUploading: boolean, hasLogo: boolean): string {
	if (isUploading) return companyCopy.logoUploading;
	return hasLogo ? companyCopy.replaceLogo : companyCopy.uploadLogo;
}

export function LogoUploadField({
	id,
	logo,
	name,
	onUploaded,
	invalid,
}: Readonly<{
	id: string;
	logo: string;
	name: string;
	onUploaded: (logo: string) => void;
	invalid?: boolean;
}>) {
	const upload = useLogoUpload(onUploaded);
	return (
		<div className="flex items-center gap-4">
			<LogoPreview logo={logo} name={name} />
			<div className="flex flex-col gap-1.5">
				<Button
					id={id}
					type="button"
					variant="outline"
					size="sm"
					aria-invalid={invalid}
					disabled={upload.isUploading}
					onClick={upload.open}
				>
					{formatUploadButtonLabel(upload.isUploading, logo !== "")}
				</Button>
				<span className="text-sm text-muted-foreground">{LOGO_MESSAGES.hint}</span>
				{upload.error && <FieldError>{upload.error}</FieldError>}
			</div>
			{upload.fileInput}
		</div>
	);
}
