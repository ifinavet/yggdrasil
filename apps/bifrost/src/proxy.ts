import { clerkMiddleware } from "@clerk/nextjs/server";
import { isLocalDevelopment } from "@workspace/auth/local";
import { type NextRequest, NextResponse } from "next/server";

const forwardSearchParams = (request: NextRequest) =>
	NextResponse.next({
		headers: {
			"x-searchParams": request.nextUrl.searchParams.toString(),
			"x-pathname": request.nextUrl.pathname,
		},
	});

export const proxy = isLocalDevelopment
	? forwardSearchParams
	: clerkMiddleware((_, request) => {
			return forwardSearchParams(request);
		});

export const config = {
	matcher: [
		"/((?!_next|[^?]*[.](?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
		"/(api|trpc)(.*)",
	],
};
