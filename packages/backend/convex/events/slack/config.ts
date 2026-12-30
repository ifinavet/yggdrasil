import { isDirectoryDisabled, readSlackConfig } from "../../iam/config";

export function isLifecycleEnabled() {
	return !isDirectoryDisabled() && !!readSlackConfig();
}
