"use client";

import * as Sentry from "@sentry/nextjs";
import NextError from "next/error";
import { useEffect } from "react";

export default function GlobalError({
	error,
}: Readonly<{
	readonly error: Error & { digest?: string };
}>) {
	useEffect(() => {
		Sentry.captureException(error);
	}, [error]);

	return (
		<html lang="no">
			<body>
				<NextError statusCode={0} title="Det oppstod en uventet feil" />
			</body>
		</html>
	);
}
