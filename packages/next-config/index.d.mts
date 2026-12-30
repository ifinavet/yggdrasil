import type { NextConfig } from "next";

export function createNextConfig(options: {
	project: string;
	widenClientFileUpload: boolean;
	redirects?: Awaited<ReturnType<NonNullable<NextConfig["redirects"]>>>;
	devIndicators?: boolean;
}): NextConfig;
