import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import AuthProvider from "./provider";

const { ClerkProvider } = vi.hoisted(() => ({
	ClerkProvider: vi.fn(
		({ children }: Readonly<{ children?: ReactNode; localization?: { locale: string } }>) =>
			children,
	),
}));

vi.mock("@clerk/nextjs", () => ({ ClerkProvider }));
vi.mock("./local", () => ({ isLocalDevelopment: false }));

it("shows sign-in and profile pages in Norwegian", () => {
	expect(renderToStaticMarkup(<AuthProvider>Innhold</AuthProvider>)).toBe("Innhold");
	expect(ClerkProvider.mock.lastCall?.[0].localization?.locale).toBe("nb-NO");
});
