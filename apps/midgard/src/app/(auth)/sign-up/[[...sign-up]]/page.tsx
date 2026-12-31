"use client";
import { useForm } from "@tanstack/react-form";
import {
	isClerkAPIResponseError,
	LocalAuthNotice,
	useAuth,
	useSignUp,
} from "@workspace/auth/client";
import { useConvexAuth } from "@workspace/auth/convex";
import { isLocalDevelopment } from "@workspace/auth/local";
import { api } from "@workspace/backend/convex/api";
import {
	clampStudyYear,
	DEGREE_TYPES,
	DEGREE_YEARS,
	findProgramDegree,
	listDegrees,
	STUDY_PROGRAMS,
} from "@workspace/shared/constants";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { FieldGroup, FieldSet } from "@workspace/ui/components/field";
import { NumberField, SelectField, TextField } from "@workspace/ui/components/form-fields";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { Title } from "@workspace/ui/components/title";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { useEffect, useRef, useState } from "react";
import { redirectFromSearch } from "@/utils/auth-redirect";
import { createSignUpError, type SignUpError, SignUpErrors } from "./sign-up-errors";
import { type SignUpFormSchema, signUpFormSchema } from "./sign-up-schema";
import { VerificationStep } from "./verification-step";

function buildPostSignUpPath() {
	return typeof window === "undefined" ? "/" : redirectFromSearch(window.location.search);
}

type PendingStudent = {
	externalId: string;
	studyProgram: SignUpFormSchema["studyProgram"];
	degree: SignUpFormSchema["degree"];
	year: number;
};

type PendingSignUp = {
	student: PendingStudent;
};

const AUTHENTICATION_TIMEOUT_MS = 15 * 1000;

function parseSignUpErrors(error: unknown): SignUpError[] {
	if (isClerkAPIResponseError(error)) return error.errors;
	return [
		createSignUpError("request_failed", "Noe gikk galt. Sjekk nettforbindelsen og prøv igjen."),
	];
}

export default function SignUpPage() {
	if (isLocalDevelopment) {
		return <LocalAuthNotice />;
	}
	return <ClerkSignUpPage />;
}

function ClerkSignUpPage() {
	const { isSignedIn } = useAuth();
	const { isLoaded, signUp, setActive } = useSignUp();
	const { isAuthenticated } = useConvexAuth();
	const posthog = usePostHog();

	const [errors, setErrors] = useState<SignUpError[]>([]);
	const [isLoading, setIsLoading] = useState(false);
	const [isVerifying, setIsVerifying] = useState(false);
	const [pendingSignUp, setPendingSignUp] = useState<PendingSignUp | null>(null);
	const [hasSignUpFailed, setHasSignUpFailed] = useState(false);

	const router = useRouter();

	const signUpForm = useForm({
		defaultValues: {
			firstName: "",
			lastName: "",
			email: "",
			password: "",
			confirmPassword: "",
			studyProgram: STUDY_PROGRAMS[0],
			degree: DEGREE_TYPES[1] as SignUpFormSchema["degree"],
			year: 1,
		},
		validators: {
			onSubmit: signUpFormSchema,
		},
		onSubmit: async ({ value }) => {
			if (!isLoaded) return;

			try {
				setErrors([]);
				setIsLoading(true);
				await signUp.create({
					firstName: value.firstName.trimEnd(),
					lastName: value.lastName.trimEnd(),
					emailAddress: value.email,
					password: value.password,
				});

				await signUp.prepareEmailAddressVerification({
					strategy: "email_code",
				});

				setIsVerifying(true);
			} catch (error) {
				setErrors(parseSignUpErrors(error));
			} finally {
				setIsLoading(false);
			}
		},
	});

	const createStudent = useMutation(api.users.students.mutations.createByExternalId);
	const isCreatingStudent = useRef(false);

	useEffect(() => {
		if (!isAuthenticated || !pendingSignUp || hasSignUpFailed || isCreatingStudent.current) return;

		isCreatingStudent.current = true;

		const createStudentProfile = async () => {
			try {
				await createStudent(pendingSignUp.student);
				setErrors([]);
				setPendingSignUp(null);

				posthog.capture("midgard-student-sign-up", {
					studyProgram: pendingSignUp.student.studyProgram,
					degree: pendingSignUp.student.degree,
					year: pendingSignUp.student.year,
				});

				router.push(buildPostSignUpPath());
			} catch (error) {
				setErrors([
					createSignUpError(
						"student_creation_failed",
						getConvexErrorMessage(
							error,
							"Studentprofilen kunne ikke opprettes. Vennligst prøv igjen.",
						),
					),
				]);
				setHasSignUpFailed(true);
				setIsLoading(false);
			} finally {
				isCreatingStudent.current = false;
			}
		};

		void createStudentProfile();
	}, [isAuthenticated, pendingSignUp, hasSignUpFailed, createStudent, posthog, router]);

	const retryProfileCreation = () => {
		setErrors([]);
		setHasSignUpFailed(false);
		setIsLoading(true);
	};

	useEffect(() => {
		if (!pendingSignUp || isAuthenticated) return;

		const timeoutId = setTimeout(() => {
			setErrors([
				createSignUpError(
					"authentication_is_slow",
					"Innloggingen tar lengre tid enn vanlig. Vent litt, eller last siden på nytt.",
				),
			]);
		}, AUTHENTICATION_TIMEOUT_MS);

		return () => clearTimeout(timeoutId);
	}, [pendingSignUp, isAuthenticated]);

	const verifyEmail = async (code: string) => {
		if (!isLoaded) return;

		try {
			setErrors([]);
			setIsLoading(true);
			const signUpAttempt = await signUp.attemptEmailAddressVerification({
				code,
			});

			if (signUpAttempt.status !== "complete") {
				setErrors([
					createSignUpError("verification_failed", "Verifisering mislyktes. Vennligst prøv igjen."),
				]);
				console.error("Verification failed", signUpAttempt);
				setIsLoading(false);
				return;
			}

			if (signUpAttempt.createdUserId === null) {
				setErrors([
					createSignUpError(
						"user_creation_failed",
						"Bruker kunne ikke opprettes. Vennligst prøv igjen.",
					),
				]);
				setIsLoading(false);
				return;
			}

			const signUpFormValues = signUpForm.state.values;

			// Store the profile before activating the session. Once signed in, the page redirects
			// away unless a sign-up is pending, and the student profile would never be created.
			setPendingSignUp({
				student: {
					externalId: signUpAttempt.createdUserId,
					studyProgram: signUpFormValues.studyProgram,
					degree: signUpFormValues.degree,
					year: signUpFormValues.year,
				},
			});

			await setActive({
				session: signUpAttempt.createdSessionId,
			});
		} catch (error) {
			setErrors(parseSignUpErrors(error));
			setPendingSignUp(null);
			setIsLoading(false);
		}
	};

	if (isSignedIn && !pendingSignUp && !hasSignUpFailed) {
		router.push(buildPostSignUpPath());
		return null;
	}

	if (isVerifying) {
		return (
			<VerificationStep
				errors={errors}
				isLoading={isLoading}
				isProfileCreationFailed={hasSignUpFailed}
				onVerify={verifyEmail}
				onRetryProfileCreation={retryProfileCreation}
			/>
		);
	}

	return (
		<ResponsiveCenterContainer className="">
			<Title>Opprett ny Bruker</Title>
			<form
				onSubmit={(e) => {
					e.preventDefault();
					void signUpForm.handleSubmit();
				}}
				className="mx-auto max-w-3xl! space-y-8"
			>
				<FieldSet>
					<FieldGroup className="grid gap-4 md:grid-cols-2">
						<signUpForm.Field name="firstName">
							{(field) => (
								<TextField
									field={field}
									id={field.name}
									label="Fornavn"
									placeholder="Ola"
									autoComplete="off"
								/>
							)}
						</signUpForm.Field>

						<signUpForm.Field name="lastName">
							{(field) => (
								<TextField
									field={field}
									id={field.name}
									label="Etternavn"
									placeholder="Nordmann"
									autoComplete="off"
								/>
							)}
						</signUpForm.Field>
					</FieldGroup>

					<FieldGroup>
						<signUpForm.Field name="email">
							{(field) => (
								<TextField
									field={field}
									id={field.name}
									label="Epost"
									description="Oppgi din UIO e-post adresse. Denne må være en gyldig (ifi.)uio.no e-post."
									placeholder="eks. olanor@uio.no"
									autoComplete="email"
								/>
							)}
						</signUpForm.Field>
					</FieldGroup>

					<FieldGroup className="grid gap-4 md:grid-cols-2">
						<signUpForm.Field name="password">
							{(field) => (
								<TextField
									field={field}
									id={field.name}
									label="Passord"
									description="Passordet må være minst 8 tegn langt."
									type="password"
									placeholder="••••••••"
									autoComplete="new-password"
								/>
							)}
						</signUpForm.Field>

						<signUpForm.Field name="confirmPassword">
							{(field) => (
								<TextField
									field={field}
									id={field.name}
									label="Bekreft passord"
									description="Bekreft passordet ditt."
									type="password"
									placeholder="••••••••"
									autoComplete="new-password"
								/>
							)}
						</signUpForm.Field>
					</FieldGroup>

					<FieldGroup>
						<signUpForm.Field
							name="studyProgram"
							listeners={{
								onChange: ({ value }) => {
									const degree = findProgramDegree(value, signUpForm.getFieldValue("degree"));
									signUpForm.setFieldValue("degree", degree);
									signUpForm.setFieldValue(
										"year",
										clampStudyYear(degree, signUpForm.getFieldValue("year")),
									);
								},
							}}
						>
							{(field) => (
								<SelectField
									field={field}
									id={field.name}
									label="Studiegrad"
									description="Oppgi hvilket studieprogram du studerer."
									options={STUDY_PROGRAMS}
									placeholder="Velg et studieprogram"
								/>
							)}
						</signUpForm.Field>
					</FieldGroup>
					<FieldGroup>
						<signUpForm.Field
							name="degree"
							listeners={{
								onChange: ({ value }) =>
									signUpForm.setFieldValue(
										"year",
										clampStudyYear(value, signUpForm.getFieldValue("year")),
									),
							}}
						>
							{(field) => (
								<signUpForm.Subscribe selector={(state) => state.values.studyProgram}>
									{(program) => (
										<SelectField
											field={field}
											id={field.name}
											label="Grad"
											description="Oppgi hvilken grad du studerer (f.eks. Bachelor, Master, etc.)."
											options={listDegrees(program)}
											placeholder="Velg en grad"
										/>
									)}
								</signUpForm.Subscribe>
							)}
						</signUpForm.Field>
					</FieldGroup>

					<FieldGroup>
						<signUpForm.Field name="year">
							{(field) => (
								<signUpForm.Subscribe selector={(state) => DEGREE_YEARS[state.values.degree]}>
									{({ first, last }) => (
										<NumberField
											field={field}
											id={field.name}
											label="År"
											description="Oppgi hvilket år du er på. (4. året er 1. året på master)"
											min={first}
											max={last}
											autoComplete="off"
										/>
									)}
								</signUpForm.Subscribe>
							)}
						</signUpForm.Field>
					</FieldGroup>
				</FieldSet>

				<div id="clerk-captcha"></div>

				<SignUpErrors errors={errors} />

				<small className="block text-sm leading-none font-medium">
					Når du registrerer en bruker på ifinavet.no så godtar du IFI-Navets{" "}
					<a href="/info/personvernerklaering" className="text-primary underline">
						personvernerklæring.
					</a>
				</small>

				<Button type="submit" className="text-primary-foreground" disabled={isLoading}>
					Opprett ny bruker
				</Button>
			</form>
		</ResponsiveCenterContainer>
	);
}
