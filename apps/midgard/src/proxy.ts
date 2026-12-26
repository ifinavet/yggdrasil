import { type ClerkMiddlewareAuth, clerkMiddleware } from "@clerk/nextjs/server";
import { isLocalDevelopment } from "@workspace/auth/local";
import { type NextRequest, NextResponse } from "next/server";

const searchParamsMiddleware = (request: NextRequest) => {
	return NextResponse.next({
		headers: {
			"x-searchParams": request.nextUrl.searchParams.toString(),
			"x-pathname": request.nextUrl.pathname,
		},
	});
};

export default isLocalDevelopment
	? searchParamsMiddleware
	: clerkMiddleware((_auth: ClerkMiddlewareAuth, req: NextRequest) => {
			return searchParamsMiddleware(req);
		});

export const config = {
	matcher: ["/((?!_next).*)", "/(api|trpc)(.*)"],
};
