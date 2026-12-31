import { expect, it, vi } from "vitest";
import { stopBackgroundWork, trackBackend } from "../../test/backgroundWork";

it("stops the work a running function schedules as it finishes", async () => {
	const scheduled = vi.fn();
	const finished = new Promise<void>((resolve) => {
		const channel = new MessageChannel();
		channel.port1.onmessage = () => {
			channel.port1.close();
			setTimeout(scheduled, 0);
			resolve();
		};
		channel.port2.postMessage(null);
	});
	trackBackend({ finishInProgressScheduledFunctions: () => finished });
	await stopBackgroundWork();
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(scheduled).not.toHaveBeenCalled();
});
