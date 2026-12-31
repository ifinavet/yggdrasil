const UPLOAD_TIMEOUT_MS = 60_000;

export async function uploadFile(
	file: Blob,
	generateUploadUrl: () => Promise<string>,
): Promise<string> {
	const response = await fetch(await generateUploadUrl(), {
		method: "POST",
		headers: { "Content-Type": file.type },
		body: file,
		signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(`Could not upload the file: ${response.status}`);
	const { storageId } = (await response.json()) as { storageId: string };
	return storageId;
}
