"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { buildTermsPath } from "@workspace/shared/semester/application";
import { MAX_TERMS_FILE_BYTES } from "@workspace/shared/semester/limits";
import { Button } from "@workspace/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@workspace/ui/components/field";
import { FileButton } from "@workspace/ui/components/file-button";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { ExternalLink, FileText, X } from "lucide-react";
import { toast } from "sonner";

const FILE_SIZE_MESSAGE = `Velg en PDF på høyst ${MAX_TERMS_FILE_BYTES / 1024 / 1024} MB.`;

export function TermsFileField({
	semester,
	locked,
}: Readonly<{ semester: Doc<"semesters">; locked: boolean }>) {
	const generateUploadUrl = useMutation(
		api.semesterPlanning.semesters.mutations.generateTermsUploadUrl,
	);
	const setTermsFile = useMutation(api.semesterPlanning.semesters.mutations.setTermsFile);
	const { isPending, error, run } = useAsyncAction();

	const upload = (file: File) =>
		run(
			async () => {
				if (file.type !== "application/pdf" || file.size > MAX_TERMS_FILE_BYTES) {
					throw new ConvexError(FILE_SIZE_MESSAGE);
				}
				const response = await fetch(await generateUploadUrl(), {
					method: "POST",
					headers: { "Content-Type": file.type },
					body: file,
				});
				if (!response.ok) throw new ConvexError("Kunne ikke laste opp PDF-en.");
				const { storageId } = (await response.json()) as { storageId: Id<"_storage"> };
				await setTermsFile({ semesterId: semester._id, fileId: storageId });
			},
			() => toast.success("Standardvilkårene er lastet opp."),
			"Kunne ikke laste opp PDF-en.",
		);

	return (
		<Field>
			<FieldLabel htmlFor="semester-terms">Standardvilkår</FieldLabel>
			<div className="flex flex-wrap items-center gap-2">
				{semester.termsFileId ? (
					<Button asChild variant="outline" size="sm">
						<a
							href={`${getHuginUrl()}${buildTermsPath(semester._id)}`}
							target="_blank"
							rel="noreferrer"
						>
							<FileText /> Vis PDF <ExternalLink />
						</a>
					</Button>
				) : (
					semester.termsUrl && (
						<span className="min-w-0 truncate text-sm text-muted-foreground">
							Lenke: {semester.termsUrl}
						</span>
					)
				)}
				<FileButton
					id="semester-terms"
					accept="application/pdf"
					disabled={locked || isPending}
					onSelect={(file) => void upload(file)}
				>
					{semester.termsFileId ? "Bytt PDF" : "Last opp PDF"}
				</FileButton>
				{semester.termsFileId && (
					<Button
						type="button"
						variant="ghost"
						size="sm"
						disabled={locked || isPending}
						onClick={() =>
							void run(
								() => setTermsFile({ semesterId: semester._id, fileId: null }),
								() => toast.success("Standardvilkårene er fjernet."),
							)
						}
					>
						<X /> Fjern
					</Button>
				)}
			</div>
			{error ? (
				<p className="text-sm text-destructive">{error}</p>
			) : (
				<FieldDescription>Bedriftene leser PDF-en på en egen side i Hugin.</FieldDescription>
			)}
		</Field>
	);
}
