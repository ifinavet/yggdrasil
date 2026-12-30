const MAC_PLATFORM = /mac/i;

export function getSearchShortcutKeys(platform: string) {
	return MAC_PLATFORM.test(platform) ? ["⌘", "K"] : ["Ctrl", "K"];
}

export function getCurrentPlatform() {
	const navigatorWithUserAgentData = navigator as Navigator & {
		userAgentData?: { platform: string };
	};
	return (
		navigatorWithUserAgentData.userAgentData?.platform ??
		(navigator.userAgent.includes("Macintosh") ? "macOS" : "")
	);
}
