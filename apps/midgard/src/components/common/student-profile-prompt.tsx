"use client";

import { Authenticated } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import {
	DEGREE_TYPES,
	refineStudentProfile,
	STUDY_PROGRAMS,
	type StudentProfile,
} from "@workspace/shared/constants";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { FieldSet } from "@workspace/ui/components/field";
import { useAppForm } from "@workspace/ui/components/form";
import { Heading } from "@workspace/ui/components/title";
import { useEscape } from "@workspace/ui/hooks/use-escape";
import { useMutation, useQuery } from "convex/react";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import {
	STUDY_FIELDS,
	StudyFields,
	type StudyValues,
	studySchema,
} from "@/components/profile/study-fields";

export default function StudentProfilePrompt() {
	return (
		<Authenticated>
			<GraduatedProfile />
			<MissingProfile />
		</Authenticated>
	);
}

function GraduatedProfile() {
	const profile = useQuery(api.users.students.queries.graduatedProfile);
	const updateProfile = useMutation(api.users.students.mutations.updateCurrent);
	const [isDismissed, setIsDismissed] = useState(false);
	const promptSection = useRef<HTMLElement>(null);
	const id = useId();

	const dismiss = useCallback(() => {
		const reopen = () => {
			flushSync(() => setIsDismissed(false));
			promptSection.current?.querySelector<HTMLElement>("[role=combobox]")?.focus();
		};
		setIsDismissed(true);
		toast("Vi spør igjen neste gang du er innom.", {
			action: { label: "Svar nå", onClick: reopen },
		});
	}, []);
	useEscape(promptSection, dismiss);

	if (!profile) return null;
	return (
		<div hidden={isDismissed} className="mx-4 mb-6 max-w-6xl sm:mx-auto sm:w-full sm:px-6">
			<Box as="section" ref={promptSection} aria-labelledby={id} className="grid gap-4 p-4 sm:p-6">
				<div className="grid gap-1.5">
					<Heading id={id} size="lg">
						Hva studerer du nå?
					</Heading>
					<p className="text-sm text-muted-foreground">Vi tror du studerer dette, stemmer det?</p>
				</div>
				<StudyForm defaultValues={profile} save={updateProfile}>
					<Button type="button" variant="outline" onClick={dismiss}>
						Ikke nå
					</Button>
				</StudyForm>
			</Box>
		</div>
	);
}

function MissingProfile() {
	const pathname = usePathname();
	const missingProfile = useQuery(api.users.students.queries.missingProfile);
	const createProfile = useMutation(api.users.students.mutations.createByExternalId);
	if (!missingProfile || pathname.startsWith("/sign-up")) return null;
	return (
		<Dialog open>
			<DialogContent showCloseButton={false}>
				<DialogHeader>
					<DialogTitle>Fullfør studentprofilen din</DialogTitle>
					<DialogDescription>
						Vi mangler studieinformasjonen din. Fyll den inn for å fortsette.
					</DialogDescription>
				</DialogHeader>
				<StudyForm
					defaultValues={{ studyProgram: STUDY_PROGRAMS[0], degree: DEGREE_TYPES[1], year: 1 }}
					save={(value) => createProfile({ ...value, ...missingProfile })}
				/>
			</DialogContent>
		</Dialog>
	);
}

function StudyForm({
	defaultValues,
	save,
	children,
}: Readonly<{
	defaultValues: StudentProfile;
	save: (value: StudyValues) => Promise<unknown>;
	children?: ReactNode;
}>) {
	const form = useAppForm({
		defaultValues: defaultValues as StudyValues,
		validators: {
			onSubmit: studySchema.superRefine(refineStudentProfile),
		},
		onSubmit: ({ value }) =>
			save(value)
				.then(() => {
					toast.success("Profilen ble oppdatert!");
				})
				.catch(() => {
					toast.error("Oi! Det oppstod en feil! Prøv igjen senere.");
				}),
	});

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				void form.handleSubmit();
			}}
			className="min-w-0 space-y-6"
		>
			<FieldSet className="min-w-0">
				<StudyFields form={form} fields={STUDY_FIELDS} />
			</FieldSet>
			<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
				{children}
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<Button type="submit" className="text-primary-foreground" disabled={isSubmitting}>
							Lagre
						</Button>
					)}
				</form.Subscribe>
			</div>
		</form>
	);
}
