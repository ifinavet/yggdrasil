import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import SignUpPage from "./page";

vi.mock("@workspace/auth/local", () => ({ isLocalDevelopment: false }));
vi.mock("@workspace/auth/client", () => ({
	useAuth: () => ({ isSignedIn: false }),
	useSignUp: () => ({ isLoaded: true }),
}));
vi.mock("@workspace/auth/convex", () => ({ useConvexAuth: () => ({ isAuthenticated: false }) }));
vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture: vi.fn() }) }));

it("labels every sign-up field and hints browsers and password managers", () => {
	const html = renderToStaticMarkup(<SignUpPage />);
	const labels = [...html.matchAll(/<label[^>]*for="([^"]+)"[^>]*>([^<]+)/g)].map(
		([, name, label]) => [name, label],
	);
	const inputs = [...html.matchAll(/<input[^>]*>/g)].map(([input]) =>
		["id", "type", "autoComplete"].map(
			(attribute) => input.match(new RegExp(` ${attribute}="([^"]*)"`, "i"))?.[1],
		),
	);

	expect(labels).toEqual([
		["firstName", "Fornavn"],
		["lastName", "Etternavn"],
		["email", "Epost"],
		["password", "Passord"],
		["confirmPassword", "Bekreft passord"],
		["studyProgram", "Studiegrad"],
		["degree", "Grad"],
		["year", "År"],
	]);
	expect(inputs).toEqual([
		["firstName", undefined, "off"],
		["lastName", undefined, "off"],
		["email", undefined, "email"],
		["password", "password", "new-password"],
		["confirmPassword", "password", "new-password"],
		["year", "number", "off"],
	]);
});
