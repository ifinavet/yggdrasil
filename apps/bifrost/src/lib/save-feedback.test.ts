import { ConvexError } from "convex/values";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { notifySave } from "./save-feedback";

vi.mock("sonner", () => ({
	toast: { success: vi.fn(), error: vi.fn() },
}));

function createFeedback() {
	return {
		title: "Bedriften ble lagt til!",
		description: "Bedrift opprettet",
		onSuccess: vi.fn(),
		onError: vi.fn(),
	};
}

beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("notifySave", () => {
	it("shows a success toast and continues when the save resolves", async () => {
		const feedback = createFeedback();

		await notifySave(Promise.resolve(), feedback);

		expect(toast.success).toHaveBeenCalledWith(
			"Bedriften ble lagt til!",
			expect.objectContaining({ description: expect.stringContaining("Bedrift opprettet") }),
		);
		expect(feedback.onSuccess).toHaveBeenCalledOnce();
		expect(feedback.onError).not.toHaveBeenCalled();
	});

	it.each([
		[
			"the reason from Convex",
			Object.assign(new ConvexError("Bedriften finnes allerede."), {
				message: "[CONVEX M(companies/mutations:create)] Uncaught ConvexError",
			}),
			"Bedriften finnes allerede.",
		],
		[
			"a general text for a server error",
			new Error("[CONVEX M(companies/mutations:create)] Server Error"),
			"Noe gikk galt. Prøv igjen.",
		],
	])("shows %s and does not continue when the save rejects", async (_name, error, description) => {
		const feedback = createFeedback();

		await notifySave(Promise.reject(error), feedback);

		expect(toast.error).toHaveBeenCalledWith("Noe gikk galt!", { description });
		expect(toast.success).not.toHaveBeenCalled();
		expect(feedback.onSuccess).not.toHaveBeenCalled();
		expect(feedback.onError).toHaveBeenCalledWith(error);
	});
});
