import { expect, it } from "vitest";
import { ACTIONS } from ".";

const DESTRUCTIVE_NAME = /\.(remove|reject|cancel|unregister|delete)/;

it("names the red button of every destructive action", () => {
	const labels = [...ACTIONS].flatMap(([name, { destructiveLabel }]) =>
		destructiveLabel ? [[name, destructiveLabel]] : [],
	);
	expect(Object.fromEntries(labels)).toEqual({
		"applications.reject": "Avslå søknaden",
		"applications.remove": "Fjern søknaden",
		"attendance.removePoint": "Slett",
		"attendance.unregister": "Meld av",
		"boardMeetings.cancel": "Avlys møtet",
		"companies.remove": "Slett",
		"companies.removeBillingAddress": "Slett",
		"companies.removeContact": "Slett",
		"jobListings.remove": "Slett",
		"orders.reject": "Avvis bestillingen",
		"semesters.remove": "Slett",
		"semesters.removeEvent": "Ta ut av planen",
	});
	expect([...ACTIONS.keys()].filter((name) => DESTRUCTIVE_NAME.test(name)).sort()).toEqual(
		labels.map(([name]) => name).sort(),
	);
});
