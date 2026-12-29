// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SignUpPage from "./page";

const signUp = vi.hoisted(() => ({
	create: vi.fn(),
	prepareEmailAddressVerification: vi.fn(),
	attemptEmailAddressVerification: vi.fn(),
}));

vi.mock("@workspace/auth/local", () => ({ isLocalDevelopment: false }));
vi.mock("@workspace/auth/client", () => ({
	isClerkAPIResponseError: (error: unknown) => error instanceof Object && "errors" in error,
	useAuth: () => ({ isSignedIn: false }),
	useSignUp: () => ({ isLoaded: true, signUp, setActive: vi.fn() }),
}));
vi.mock("@workspace/auth/convex", () => ({ useConvexAuth: () => ({ isAuthenticated: false }) }));
vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture: vi.fn() }) }));

const REQUEST_FAILED = "Noe gikk galt. Sjekk nettforbindelsen og prøv igjen.";
const failures = [
	["a lost connection", new TypeError("Failed to fetch"), REQUEST_FAILED],
	[
		"a Clerk refusal",
		{ errors: [{ code: "refused", longMessage: "Clerk sa nei." }] },
		"Clerk sa nei.",
	],
] as const;

describe("SignUpPage failures", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		vi.resetAllMocks();
		container = document.createElement("div");
		document.body.append(container);
		root = createRoot(container);
		act(() => root.render(<SignUpPage />));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
	});

	function type(id: string, value: string) {
		const input = container.querySelector<HTMLInputElement>(`#${id}`);
		const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
		act(() => {
			setValue?.call(input, value);
			input?.dispatchEvent(new Event("input", { bubbles: true }));
		});
	}

	async function submit() {
		await act(async () => {
			container.querySelector("form")?.requestSubmit();
			await new Promise((resolve) => setTimeout(resolve));
		});
	}

	async function register() {
		type("firstName", "Kari");
		type("lastName", "Nordmann");
		type("email", "karin@uio.no");
		type("password", "langt-passord");
		type("confirmPassword", "langt-passord");
		await submit();
	}

	const listErrorTexts = () =>
		[...container.querySelectorAll("li")].map((item) => item.textContent);

	it.each(failures)("shows %s while creating the account", async (_, error, message) => {
		signUp.create.mockRejectedValueOnce(error);
		await register();

		expect(signUp.create).toHaveBeenCalledOnce();
		expect(listErrorTexts()).toEqual([message]);
		expect(container.querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(false);

		await submit();
		expect(signUp.prepareEmailAddressVerification).toHaveBeenCalledOnce();
		expect(container.querySelector("#firstName")).toBeNull();
		expect(listErrorTexts()).toEqual([]);
	});

	it.each(failures)("shows %s while verifying the code", async (_, error, message) => {
		signUp.attemptEmailAddressVerification.mockRejectedValueOnce(error);
		await register();
		type("code", "123456");
		await submit();

		expect(signUp.attemptEmailAddressVerification).toHaveBeenCalledExactlyOnceWith({
			code: "123456",
		});
		expect(listErrorTexts()).toEqual([message]);
	});
});
