import { expect, it } from "vitest";
import { ACTIONS } from ".";

const DESTRUCTIVE_NAME = /\.(remove|reject|cancel|unregister|delete|vacate)/;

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
		"events.removeOrganizer": "Fjern arrangøren",
		"events.removeReportLink": "Stopp delingen",
		"invoices.cancel": "Avbryt fakturaen",
		"jobListings.remove": "Slett",
		"orders.reject": "Avvis bestillingen",
		"organization.removeGroup": "Slett",
		"organization.removePosition": "Slett",
		"organization.vacatePosition": "Fjern vervet",
		"reminders.remove": "Slett",
		"semesters.remove": "Slett",
		"semesters.removeEvent": "Ta ut av planen",
	});
	expect([...ACTIONS.keys()].filter((name) => DESTRUCTIVE_NAME.test(name)).sort()).toEqual(
		labels.map(([name]) => name).sort(),
	);
});
