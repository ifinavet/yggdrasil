import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import NavetHeader from "./header";

const { PassThrough } = vi.hoisted(() => ({
	PassThrough: ({ children }: { children: ReactNode }) => children,
}));

vi.mock("@workspace/auth/client", () => ({
	SignOutButton: PassThrough,
	useUser: () => ({ user: null }),
}));
vi.mock("@workspace/auth/convex", () => ({
	Authenticated: () => null,
	AuthLoading: () => null,
	Unauthenticated: PassThrough,
}));
vi.mock("@workspace/ui/components/header", () => ({
	default: ({ navigation }: { navigation: ReactNode }) => navigation,
}));
vi.mock("@workspace/ui/components/navigation-menu", () => ({
	NavigationMenu: ({ children }: { children: ReactNode }) => <nav>{children}</nav>,
	NavigationMenuContent: PassThrough,
	NavigationMenuItem: PassThrough,
	NavigationMenuLink: PassThrough,
	NavigationMenuList: PassThrough,
	NavigationMenuTrigger: PassThrough,
}));

it("offers the same events menu in the large and medium navigation", () => {
	const menus = renderToStaticMarkup(<NavetHeader />)
		.split("<nav>")
		.map((menu) => [...menu.matchAll(/href="([^"]+)"/g)].map(([, href]) => href));
	const events = ["/events", "/events", "/events?external=true", "/job-listings"];

	expect(menus.filter((hrefs) => hrefs.includes("/events?external=true"))).toEqual([
		[...events, "/companies", "/students", "/students", "/contact", "/organization"],
		events,
	]);
});
