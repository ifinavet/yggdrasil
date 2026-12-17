import {expect,it} from "vitest";
import {admissionApplicationFixture,insertInterview} from "../../../test/admissions-fixtures";
import {insertStudent,insertUser,asUser,grantRole} from "../../../test/fixtures";
import {finishOperation} from "../../../test/admissions-workflow";
import {api,internal} from "../../_generated/api";

it("publication leaves applications open until deadline",async()=>{
	const {adminClient,periodId,t,applicationId,now}=await admissionApplicationFixture({hidden:false});
	const applicant=await insertUser(t,"new@uio.no");
	await insertStudent(t,applicant._id);
	const applicantClient=asUser(t,applicant);
	await insertInterview(t,periodId,applicationId);
	await adminClient.mutation(api.admissions.mutations.publish,{periodId,expectedRevision:1});
	expect(await applicantClient.query(api.admissions.queries.applicationContext,{now})).toMatchObject({isOpen:true});
	expect(await t.query(api.admissions.queries.openApplicationWindow,{now})).not.toBeNull();
	await applicantClient.mutation(api.admissions.mutations.saveApplication,{periodId,expectedRevision:0,submit:true,consent:true,availability:[],about:"New",motivation:"Yes",group:"unsure"});
	expect(await applicantClient.query(api.admissions.queries.applicationContext,{now:now+86400001})).toMatchObject({isOpen:false});
});

it("guarded date edits preserve existing submissions",async()=>{
	const {adminClient,applicantClient,periodId,now}=await admissionApplicationFixture({status:"published"});
	const extend={periodId,expectedRevision:1,settings:{applicationEndAt:now+36*3600000}};
	await expect(applicantClient.mutation(api.admissions.board.updateSettings,extend)).rejects.toThrow();
	await adminClient.mutation(api.admissions.board.updateSettings,extend);
	const overview=await adminClient.query(api.admissions.queries.adminOverview,{periodId});
	expect(overview?.period).toMatchObject({status:"published",applicationEndAt:now+36*3600000,revision:2});
	expect(overview?.candidates).toHaveLength(1);
	await expect(adminClient.mutation(api.admissions.board.updateSettings,extend)).rejects.toThrow("endret");
	for(const settings of [{applicationStartAt:now+3600000},{applicationEndAt:now-10},{applicationEndAt:now+72*3600000}]){
		await expect(adminClient.mutation(api.admissions.board.updateSettings,{...extend,expectedRevision:2,settings})).rejects.toThrow();
	}
});

it("changed settings cannot publish an obsolete schedule",async()=>{
	const {adminClient,periodId,applicationId,t}=await admissionApplicationFixture();
	await insertInterview(t,periodId,applicationId);
	const update=adminClient.mutation(api.admissions.board.updateSettings,{periodId,expectedRevision:1,settings:{duration:30}});
	await expect(update).rejects.toThrow("intervju");
	const overview=await adminClient.query(api.admissions.queries.adminOverview,{periodId});
	expect(overview?.period.duration).toBe(15);
	expect(overview?.interviews[0]?.revision).toBe(1);
});

it("prevents removing a draft interviewer until the draft is cleared",async()=>{
	const {adminClient,t,periodId,applicationId,admin}=await admissionApplicationFixture();
	const [second,third]=await Promise.all(["two","three"].map(async name=>{
		const person=await insertUser(t,`${name}@ifinavet.no`);
		await grantRole(t,person._id,"internal"); return person;
	}));
	if(!second||!third)throw new Error("Missing interviewers");
	const interviewer=(userId:typeof admin._id)=>({userId,selectedCalendarIds:["navet"]});
	await t.run(ctx=>ctx.db.patch(periodId,{interviewers:[interviewer(admin._id),interviewer(second._id)]}));
	await insertInterview(t,periodId,applicationId,{interviewerIds:[admin._id,second._id]});
	await expect(adminClient.mutation(api.admissions.board.updateSettings,{periodId,expectedRevision:1,settings:{},interviewers:[interviewer(admin._id),interviewer(third._id)]})).rejects.toThrow("utkast");
});

it("soft deletes the period while purging applicant data and allowing the next intake",async()=>{
	const {adminClient,applicantClient,periodId,t,admin,applicationId,now}=await admissionApplicationFixture(
		{hidden:false},{notes:"Private",decision:"rejected",decisionSentAt:Date.now()},
	);
	await t.run(ctx=>ctx.db.patch(periodId,{roundHistory:[{decisions:[{applicationId,decision:"rejected"}]}]}));
	await adminClient.mutation(api.admissions.mutations.closePeriod,{periodId});
	await finishOperation(t,`close-archive:${periodId}`);
	expect(await t.run(ctx=>ctx.db.get(periodId))).toMatchObject({deletedAt:expect.any(Number),roundHistory:[],room:"Beta"});
	expect(await t.run(ctx=>ctx.db.get(applicationId))).toBeNull();
	expect(await adminClient.query(api.admissions.queries.adminOverview,{periodId})).toBeNull();
	expect(await applicantClient.query(api.admissions.queries.applicationContext,{now})).toBeNull();
	expect(await t.query(api.admissions.queries.openApplicationWindow,{now})).toBeNull();
	expect(await t.mutation(internal.admissions.internal.closeExpiredPeriod,{periodId})).toBe(false);
	const helper=await insertUser(t,"nexthelper@ifinavet.no");
	await grantRole(t,helper._id,"internal");
	const next=await adminClient.mutation(api.admissions.mutations.createPeriod,{
		applicationStartAt:now-1000,applicationEndAt:now+86400000,interviewStartAt:now+2*86400000,interviewEndAt:now+4*86400000,
		interviewers:[admin,helper].map(person=>({userId:person._id,selectedCalendarIds:[]})),
	});
	expect((await adminClient.query(api.admissions.queries.adminOverview,{}))?.period._id).toBe(next);
});
