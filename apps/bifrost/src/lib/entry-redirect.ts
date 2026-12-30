import { type NextRequest, NextResponse } from "next/server";

export const ENTRY_PATH = "/events";

export function buildEntryRedirect(request: NextRequest): NextResponse | undefined {
	const isInternalNavigation = request.headers.get("sec-fetch-site") === "same-origin";
	if (request.nextUrl.pathname !== "/" || isInternalNavigation) return undefined;
	return NextResponse.redirect(new URL(ENTRY_PATH, request.url));
}
