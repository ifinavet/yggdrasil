import { setupMember } from "./assistant";
import { insertApplication, insertSemester, loadApplication, runLive, setup } from "./fixtures";

export const PLAN_DATE = "2027-02-09";

export async function setupPlan() {
	const { t, companyId } = await setup();
	const leader = await setupMember(t, { position: "Leder", firstName: "Lea" });
	const semesterId = await insertSemester(t, { defaultEventStartTime: "16:15" });
	const datesByDay = new Map(
		await Promise.all(
			[PLAN_DATE, "2027-02-16"].map(
				async (day) =>
					[
						day,
						await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: day })),
					] as const,
			),
		),
	);
	const applicationId = await insertApplication(t, semesterId);
	return {
		t,
		companyId,
		leader,
		semesterId,
		datesByDay,
		getApplication: () => loadApplication(t, applicationId),
		getSemester: () => runLive(t, (ctx) => ctx.db.get(semesterId)),
	};
}
