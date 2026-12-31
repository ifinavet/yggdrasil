import ClerkProvider from "@workspace/auth/provider";
import { PostHogPageView } from "@workspace/auth/telemetry-client";
import { BIFROST_LOCAL_URL } from "@workspace/shared/constants";
import { SidebarInset, SidebarProvider } from "@workspace/ui/components/sidebar";
import { Toaster } from "@workspace/ui/components/sonner";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { ThemeProvider } from "next-themes";
import { Suspense } from "react";
import { AppSkeleton } from "@/components/common/app-skeleton";
import "./globals.css";
import { getAuthToken, hasAdminRights, hasBasicRights } from "@workspace/auth";
import ConvexClientProvider from "@workspace/auth/convex-client";
import { api } from "@workspace/backend/convex/api";
import { fetchQuery } from "convex/nextjs";
import { AssistantProvider } from "@/components/assistant/assistant-provider";
import { AssistantLauncher } from "@/components/assistant/launcher";
import Header from "@/components/common/header";
import BifrostSidebar from "@/components/common/sidebar/sidebar";
import { ContactPrompt } from "@/components/organization/contact-prompt";
import UnauthorizedPage from "./unauthorized";

const siteUrl = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : BIFROST_LOCAL_URL;

export const metadata: Metadata = {
	metadataBase: new URL(siteUrl),
	title: {
		template: "%s | Navet - Bifrost",
		default: "Navet - Bifrost",
	},
};

const interSans = Inter({
	display: "swap",
	subsets: ["latin"],
});

export default function RootLayout({
	children,
}: Readonly<{
	readonly children: React.ReactNode;
}>) {
	return (
		<html lang="nb" suppressHydrationWarning>
			<body className={`antialiased ${interSans.className}`}>
				<Suspense fallback={<AppSkeleton />}>
					<ClerkProvider>
						<ConvexClientProvider>
							<SidebarProvider>
								<ThemeProvider
									attribute="class"
									defaultTheme="light"
									enableSystem
									disableTransitionOnChange
								>
									<Suspense fallback={<AppSkeleton />}>
										<AuthorizedContent>{children}</AuthorizedContent>
									</Suspense>
								</ThemeProvider>
							</SidebarProvider>
						</ConvexClientProvider>
					</ClerkProvider>
				</Suspense>
			</body>
		</html>
	);
}

async function getMissingContact() {
	const token = await getAuthToken();
	return await fetchQuery(api.users.organization.contactPrompt.missing, {}, { token });
}

async function AuthorizedContent({ children }: Readonly<{ children: React.ReactNode }>) {
	const [hasRights, isAdmin, missingContact] = await Promise.all([
		hasBasicRights(),
		hasAdminRights(),
		getMissingContact(),
	]);

	if (!hasRights) {
		return <UnauthorizedPage />;
	}

	return (
		<>
			<BifrostSidebar />
			<AssistantProvider isAdmin={isAdmin}>
				<SidebarInset className="max-h-full min-w-0 max-md:has-[[data-assistant-button]]:pb-16">
					<AssistantLauncher />
					<Header />
					<main className="flex max-h-full flex-col gap-4 p-4">
						<ContactPrompt initialMissingContact={missingContact} />
						{children}
					</main>
				</SidebarInset>
			</AssistantProvider>
			<Toaster richColors position="top-center" />
			<Suspense fallback={null}>
				<PostHogPageView site="bifrost" />
			</Suspense>
		</>
	);
}
