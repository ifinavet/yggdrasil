import { useForm } from "@tanstack/react-form";
import { Button } from "@workspace/ui/components/button";
import { Card } from "@workspace/ui/components/card";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldError,
	FieldGroup,
	FieldLabel,
} from "@workspace/ui/components/field";
import { isFieldInvalid } from "@workspace/ui/components/form-fields";
import {
	InputOTP,
	InputOTPGroup,
	InputOTPSeparator,
	InputOTPSlot,
} from "@workspace/ui/components/input-otp";
import ResponsiveCenterContainer from "@workspace/ui/components/responsive-center-container";
import { Title } from "@workspace/ui/components/title";
import { type SignUpError, SignUpErrors } from "./sign-up-errors";
import { verificationSchema } from "./sign-up-schema";

export function VerificationStep({
	errors,
	isLoading,
	isProfileCreationFailed,
	onVerify,
	onRetryProfileCreation,
}: Readonly<{
	errors: SignUpError[];
	isLoading: boolean;
	isProfileCreationFailed: boolean;
	onVerify: (code: string) => Promise<void>;
	onRetryProfileCreation: () => void;
}>) {
	const verificationForm = useForm({
		defaultValues: { code: "" },
		validators: { onSubmit: verificationSchema },
		onSubmit: ({ value }) => onVerify(value.code),
	});

	return (
		<ResponsiveCenterContainer className="h-full max-w-3xl!">
			<Title>Opprett ny Bruker</Title>
			<div className="mt-8 grid h-3/5 place-content-center">
				<Card className="m-auto w-80 p-8">
					<form
						onSubmit={(e) => {
							e.preventDefault();
							void verificationForm.handleSubmit();
						}}
						className="w-full space-y-6"
					>
						<FieldGroup className="w-full">
							<verificationForm.Field name="code">
								{(field) => {
									const isInvalid = isFieldInvalid(field);
									return (
										<Field data-invalid={isInvalid} className="w-full">
											<FieldContent>
												<FieldLabel>Verifiserings kode</FieldLabel>
												<FieldDescription>
													Skriv inn koden du har fått på e-post for å verifisere brukeren din.
												</FieldDescription>
											</FieldContent>
											<InputOTP
												maxLength={6}
												id={field.name}
												name={field.name}
												value={field.state.value}
												onChange={(value) => field.handleChange(value)}
												className="w-full"
											>
												<InputOTPGroup className="w-fit">
													<InputOTPSlot index={0} />
													<InputOTPSlot index={1} />
													<InputOTPSlot index={2} />
												</InputOTPGroup>
												<InputOTPSeparator />
												<InputOTPGroup className="w-fit">
													<InputOTPSlot index={3} />
													<InputOTPSlot index={4} />
													<InputOTPSlot index={5} />
												</InputOTPGroup>
											</InputOTP>
											{isInvalid && <FieldError errors={field.state.meta.errors} />}
										</Field>
									);
								}}
							</verificationForm.Field>
						</FieldGroup>
						<SignUpErrors errors={errors} />
						{isProfileCreationFailed && (
							<Button type="button" variant="outline" onClick={onRetryProfileCreation}>
								Prøv å opprette studentprofilen på nytt
							</Button>
						)}

						<Button type="submit" disabled={isLoading}>
							Fullfør oppretting
						</Button>
					</form>
				</Card>
			</div>
		</ResponsiveCenterContainer>
	);
}
