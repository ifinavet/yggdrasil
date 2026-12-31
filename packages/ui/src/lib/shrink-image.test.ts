// @vitest-environment jsdom
import { MAX_IMAGE_BYTES } from "@workspace/shared/files";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shrinkImage } from "./shrink-image";

const createImage = (name: string, size: number, type = "image/png") =>
	new File([new Uint8Array(size)], name, { type });

describe("shrinkImage", () => {
	const context = { fillStyle: "", fillRect: vi.fn(), drawImage: vi.fn() };
	beforeEach(() => {
		vi.stubGlobal(
			"createImageBitmap",
			vi.fn(async () => ({ width: 4000, height: 2000, close: vi.fn() })),
		);
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
		vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done, type) =>
			done(new Blob(["jpeg"], { type })),
		);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("keeps small images and other files as they are", async () => {
		const logo = createImage("logo.png", MAX_IMAGE_BYTES);
		const document = createImage("plan.pdf", MAX_IMAGE_BYTES + 1, "application/pdf");
		expect(await shrinkImage(logo)).toBe(logo);
		expect(await shrinkImage(document)).toBe(document);
	});

	it("draws a large image smaller, as a JPEG with a matching name", async () => {
		const image = await shrinkImage(createImage("IMG.2026.PNG", MAX_IMAGE_BYTES + 1));
		expect([image.name, image.type]).toEqual(["IMG.2026.jpg", "image/jpeg"]);
		expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1568, 784);
	});

	it("keeps an image the browser cannot read", async () => {
		vi.mocked(createImageBitmap).mockRejectedValue(new Error("Unsupported"));
		const image = createImage("logo.svg", MAX_IMAGE_BYTES + 1, "image/svg+xml");
		expect(await shrinkImage(image)).toBe(image);
	});
});
