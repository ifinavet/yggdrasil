import { clerkMiddleware } from "@clerk/nextjs/server";
import { isLocalDevelopment } from "@workspace/auth/local";
import { NextResponse } from "next/server";

export const proxy = isLocalDevelopment ? () => NextResponse.next() : clerkMiddleware();

export const config = {
	matcher: [
		"/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
		"/(api|trpc)(.*)",
	],
};
