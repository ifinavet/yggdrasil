import type { ClerkAPIError } from "@workspace/auth/client";

export type SignUpError = Pick<ClerkAPIError, "code" | "longMessage">;

export function signUpError(code: string, longMessage: string): SignUpError {
	return { code, longMessage };
}

export function SignUpErrors({ errors }: Readonly<{ errors: SignUpError[] }>) {
	const uniqueErrors = errors.filter(
		(error, index) => errors.findIndex((candidate) => candidate.code === error.code) === index,
	);
	if (uniqueErrors.length === 0) return null;
	return (
		<ul className="list-disc space-y-1 pl-5 text-destructive text-sm">
			{uniqueErrors.map((error) => (
				<li key={error.code}>{error.longMessage}</li>
			))}
		</ul>
	);
}
