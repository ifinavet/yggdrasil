import { directoriesDisabled, slackConfig } from "../../iam/config";

export function lifecycleEnabled() {
	return !directoriesDisabled() && !!slackConfig();
}
