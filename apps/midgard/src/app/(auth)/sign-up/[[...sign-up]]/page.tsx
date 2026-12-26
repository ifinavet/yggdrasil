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
	DEGREE_TYPES,
	DEGREE_YEARS,
	degreesFor,
	fittingDegree,
	fittingYear,
	STUDY_PROGRAMS,
} from "@workspace/shared/constants";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { FieldGroup, FieldSet } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import { Title } from "@workspace/ui/components/title";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import { usePostHog } from "posthog-js/react";
import { useEffect, useRef, useState } from "react";
import { redirectFromSearch } from "@/utils/auth-redirect";
import { type SignUpError, SignUpErrors, signUpError } from "./sign-up-errors";
import { SignUpField, TextField } from "./sign-up-field";
import { type SignUpFormSchema, signUpFormSchema } from "./sign-up-schema";
import { VerificationStep } from "./verification-step";

function postSignUpPath() {
	return typeof window === "undefined" ? "/" : redirectFromSearch(window.location.search);
}

type PendingStudent = {
	externalId: string;
	studyProgram: SignUpFormSchema["studyProgram"];
	degree: SignUpFormSchema["degree"];
	year: number;
	name: string;
};

type PendingSignUp = {
	student: PendingStudent;
	email: string;
};

const AUTHENTICATION_TIMEOUT_MS = 15 * 1000;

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
	const postHog = usePostHog();

	const [errors, setErrors] = useState<SignUpError[]>([]);
	const [loading, setLoading] = useState(false);
	const [verifying, setVerifying] = useState(false);
	const [pendingSignUp, setPendingSignUp] = useState<PendingSignUp | null>(null);
	const [signUpCompletionFailed, setSignUpCompletionFailed] = useState(false);

	const router = useRouter();

	const signUpForm = useForm({
		defaultValues: {
			firstName: "",
			lastName: "",
			email: "",
			password: "",
			confirmPassword: "",
			studyProgram: STUDY_PROGRAMS[0] as SignUpFormSchema["studyProgram"],
			degree: DEGREE_TYPES[1] as SignUpFormSchema["degree"],
			year: 1,
		},
		validators: {
			onSubmit: signUpFormSchema,
		},
		onSubmit: async ({ value }) => {
			if (!isLoaded) return;

			try {
				setLoading(true);
				await signUp.create({
					firstName: value.firstName.trimEnd(),
					lastName: value.lastName.trimEnd(),
					emailAddress: value.email,
					password: value.password,
				});

				await signUp.prepareEmailAddressVerification({
					strategy: "email_code",
				});

				setVerifying(true);
			} catch (error) {
				if (isClerkAPIResponseError(error)) setErrors(error.errors);
			} finally {
				setLoading(false);
			}
		},
	});

	const createStudent = useMutation(api.users.students.mutations.createByExternalId);
	const isCreatingStudent = useRef(false);

	useEffect(() => {
		if (!isAuthenticated || !pendingSignUp || signUpCompletionFailed || isCreatingStudent.current)
			return;

		isCreatingStudent.current = true;

		const createStudentProfile = async () => {
			try {
				await createStudent(pendingSignUp.student);
				setErrors([]);
				setPendingSignUp(null);

				postHog.capture("midgard-student-sign-up", {
					email: pendingSignUp.email,
					studyProgram: pendingSignUp.student.studyProgram,
					degree: pendingSignUp.student.degree,
					year: pendingSignUp.student.year,
					name: pendingSignUp.student.name,
				});

				router.push(postSignUpPath());
			} catch (error) {
				setErrors([
					signUpError(
						"student_creation_failed",
						convexErrorMessage(
							error,
							"Studentprofilen kunne ikke opprettes. Vennligst prøv igjen.",
						),
					),
				]);
				setSignUpCompletionFailed(true);
				setLoading(false);
			} finally {
				isCreatingStudent.current = false;
			}
		};

		void createStudentProfile();
	}, [isAuthenticated, pendingSignUp, signUpCompletionFailed, createStudent, postHog, router]);

	const retryProfileCreation = () => {
		setErrors([]);
		setSignUpCompletionFailed(false);
		setLoading(true);
	};

	useEffect(() => {
		if (!pendingSignUp || isAuthenticated) return;

		const timeoutId = setTimeout(() => {
			setErrors([
				signUpError(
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
			setLoading(true);
			const signUpAttempt = await signUp.attemptEmailAddressVerification({
				code,
			});

			if (signUpAttempt.status !== "complete") {
				setErrors([
					signUpError("verification_failed", "Verifisering mislyktes. Vennligst prøv igjen."),
				]);
				console.error("Verification failed", signUpAttempt);
				setLoading(false);
				return;
			}

			if (signUpAttempt.createdUserId === null) {
				setErrors([
					signUpError("user_creation_failed", "Bruker kunne ikke opprettes. Vennligst prøv igjen."),
				]);
				setLoading(false);
				return;
			}

			const signUpFormValues = signUpForm.state.values;

			// Store the profile before activating the session. Once signed in, the page redirects
			// away unless a sign-up is pending, and the student profile would never be created.
			setPendingSignUp({
				email: signUpFormValues.email,
				student: {
					externalId: signUpAttempt.createdUserId,
					studyProgram: signUpFormValues.studyProgram,
					degree: signUpFormValues.degree,
					year: signUpFormValues.year,
					name: `${signUpFormValues.firstName} ${signUpFormValues.lastName}`,
				},
			});

			await setActive({
				session: signUpAttempt.createdSessionId,
			});
		} catch (error) {
			if (isClerkAPIResponseError(error)) setErrors(error.errors);
			setPendingSignUp(null);
			setLoading(false);
		}
	};

	if (isSignedIn && !pendingSignUp && !signUpCompletionFailed) {
		router.push(postSignUpPath());
		return null;
	}

	if (verifying) {
		return (
			<VerificationStep
				errors={errors}
				loading={loading}
				profileCreationFailed={signUpCompletionFailed}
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
					signUpForm.handleSubmit();
				}}
				className="mx-auto max-w-3xl! space-y-8"
			>
				<FieldSet>
					<FieldGroup className="grid gap-4 md:grid-cols-2">
						<signUpForm.Field name="firstName">
							{(field) => (
								<TextField field={field} label="Fornavn" placeholder="Ola" autoComplete="off" />
							)}
						</signUpForm.Field>

						<signUpForm.Field name="lastName">
							{(field) => (
								<TextField
									field={field}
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
									const degree = fittingDegree(value, signUpForm.getFieldValue("degree"));
									signUpForm.setFieldValue("degree", degree);
									signUpForm.setFieldValue(
										"year",
										fittingYear(degree, signUpForm.getFieldValue("year")),
									);
								},
							}}
						>
							{(field) => (
								<SignUpField
									field={field}
									label="Studiegrad"
									description="Oppgi hvilket studieprogram du studerer."
								>
									<Select
										onValueChange={(v) => field.handleChange(v as SignUpFormSchema["studyProgram"])}
										value={field.state.value}
									>
										<SelectTrigger className="w-full">
											<SelectValue placeholder="Velg et studieprogram" />
										</SelectTrigger>
										<SelectContent>
											{STUDY_PROGRAMS.map((program) => (
												<SelectItem key={program} value={program}>
													{program}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</SignUpField>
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
										fittingYear(value, signUpForm.getFieldValue("year")),
									),
							}}
						>
							{(field) => (
								<SignUpField
									field={field}
									label="Grad"
									description="Oppgi hvilken grad du studerer (f.eks. Bachelor, Master, etc.)."
								>
									<Select
										onValueChange={(v) => field.handleChange(v as SignUpFormSchema["degree"])}
										value={field.state.value}
									>
										<SelectTrigger className="w-full">
											<SelectValue placeholder="Velg en grad" />
										</SelectTrigger>
										<SelectContent>
											<signUpForm.Subscribe selector={(state) => state.values.studyProgram}>
												{(program) =>
													degreesFor(program).map((degree) => (
														<SelectItem key={degree} value={degree}>
															{degree}
														</SelectItem>
													))
												}
											</signUpForm.Subscribe>
										</SelectContent>
									</Select>
								</SignUpField>
							)}
						</signUpForm.Field>
					</FieldGroup>

					<FieldGroup>
						<signUpForm.Field name="year">
							{(field) => (
								<SignUpField
									field={field}
									label="År"
									description="Oppgi hvilket år du er på. (4. året er 1. året på master)"
								>
									<signUpForm.Subscribe selector={(state) => DEGREE_YEARS[state.values.degree]}>
										{({ first, last }) => (
											<Input
												id={field.name}
												name={field.name}
												value={field.state.value}
												onBlur={field.handleBlur}
												onChange={(e) => field.handleChange(Number.parseInt(e.target.value, 10))}
												type="number"
												min={first}
												max={last}
												autoComplete="off"
											/>
										)}
									</signUpForm.Subscribe>
								</SignUpField>
							)}
						</signUpForm.Field>
					</FieldGroup>
				</FieldSet>

				<div id="clerk-captcha"></div>

				<SignUpErrors errors={errors} />

				<small className="block font-medium text-sm leading-none">
					Når du registrerer en bruker på ifinavet.no så godtar du IFI-Navets{" "}
					<a
						href="/info/personvernerklaering"
						className="text-primary underline dark:text-primary-foreground"
					>
						personvernerklæring.
					</a>
				</small>

				<Button type="submit" className="text-primary-foreground" disabled={loading}>
					Opprett ny bruker
				</Button>
			</form>
		</ResponsiveCenterContainer>
	);
}
