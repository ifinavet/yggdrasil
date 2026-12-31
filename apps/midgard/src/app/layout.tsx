import { MIDGARD_LOCAL_URL, MIDGARD_URL } from "@workspace/shared/constants";
import type { Metadata } from "next";
import "./globals.css";
import ConvexClientProvider from "@workspace/auth/convex-client";
import ClerkProvider from "@workspace/auth/provider";
import { PostHogPageView } from "@workspace/auth/telemetry-client";
import Footer from "@workspace/ui/components/footer";
import { Toaster } from "@workspace/ui/components/sonner";
import { eina } from "@workspace/ui/fonts/eina-font";
import { ThemeProvider } from "@workspace/ui/providers/theme-provider";
import { Suspense } from "react";
import { Consent } from "@/components/common/consent";
import Header from "@/components/common/header";
import { JsonLd } from "@/components/common/json-ld";
import PendingOfferBanner from "@/components/common/pending-offer-banner";
import StudentProfilePrompt from "@/components/common/student-profile-prompt";
import { organizationJsonLd } from "@/lib/structured-data";

const deploymentUrl = process.env.VERCEL_URL
	? `https://${process.env.VERCEL_URL}`
	: MIDGARD_LOCAL_URL;
const siteUrl = process.env.VERCEL_ENV === "production" ? MIDGARD_URL : deploymentUrl;

export const metadata: Metadata = {
	metadataBase: new URL(siteUrl),
	title: {
		default: "Navet",
		template: "%s | Navet",
	},
	description:
		"Navet er bedriftskontakten ved Institutt for informatikk, Universitetet i Oslo. Vi er bindeleddet mellom informatikkstudentene og bedriftene.",
	openGraph: { siteName: "Navet", locale: "nb_NO", type: "website" },
};

export default function RootLayout({
	children,
}: Readonly<{
	readonly children: React.ReactNode;
}>) {
	return (
		<html lang="no" suppressHydrationWarning>
			<body className={`${eina.className} antialiased`}>
				<Suspense fallback={null}>
					<ClerkProvider>
						<ConvexClientProvider>
							<ThemeProvider>
								<div className="flex h-screen flex-col overflow-y-auto">
									<JsonLd data={organizationJsonLd} />
									<Header />
									<main className="mb-12 flex-1">
										<PendingOfferBanner />
										<StudentProfilePrompt />
										{children}
									</main>
									<Footer />
									<Toaster richColors expand position="top-center" />
								</div>
								<Consent />
								<Suspense fallback={null}>
									<PostHogPageView site="midgard" />
								</Suspense>
							</ThemeProvider>
						</ConvexClientProvider>
					</ClerkProvider>
				</Suspense>
			</body>
		</html>
	);
}
