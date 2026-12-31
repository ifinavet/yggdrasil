import { isImage, MAX_IMAGE_BYTES } from "@workspace/shared/files";

const MAX_EDGE_PX = 1568;
const JPEG_QUALITY = 0.85;

async function drawJpeg(file: File): Promise<Blob | null> {
	const image = await createImageBitmap(file);
	const scale = Math.min(1, MAX_EDGE_PX / Math.max(image.width, image.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(image.width * scale));
	canvas.height = Math.max(1, Math.round(image.height * scale));
	const context = canvas.getContext("2d");
	if (!context) return null;
	context.fillStyle = "white";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	image.close();
	return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
}

export async function shrinkImage(file: File): Promise<File> {
	if (!isImage(file.type) || file.size <= MAX_IMAGE_BYTES) return file;
	const jpeg = await drawJpeg(file).catch(() => null);
	if (!jpeg) return file;
	return new File([jpeg], file.name.replace(/(\.[^.]*)?$/, ".jpg"), { type: jpeg.type });
}
