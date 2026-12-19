# Running admissions in Bifrost

Select **Start opptak** and choose the application dates and interview days in Oslo time. Hiding the banner leaves the application link usable. Publishing interviews also leaves applications open until the deadline. In **Innstillinger**, the board can change the opening time before opening and the deadline before it passes. Changing the opening semester requires a new intake.

Select calendars for each interviewer. Parallel interviews need separate rooms and separate pairs of interviewers. The board must reserve the rooms separately. Check the proposal before approving it. Assigning a room to a published interview sends a correction.

To change the schedule rules, use **Innstillinger → Fjern utkast** to release unpublished drafts for a new proposal. This preserves the applications and sends no email. Approved interviews stay in place. Move affected interviews before removing their interviewers.

Check pending offers, unsent decisions and future interviews before **Avslutt opptaket**. Closing expires pending offers and cancels scheduled interviews. After cleanup, Bifrost permanently removes application data, including notes, interview records and delivery history. The intake settings remain archived and a new intake can start.


## Reviewing emails

Before publishing, changing published interviews or sending decisions, select a recipient in the confirmation dialog. Check the message and send a test to the signed-in administrator if needed. Reminder and welcome previews are examples. The latter hides the password and invitation link. Return to the original message to confirm.

Choose a unique Navet address and reply deadline for the named candidate. Group assignment is optional and defaults to unassigned, even if the candidate expressed a preference. Assign it later in **Organisasjon**. **Lagre utkast** saves without notifying anyone. Use **Se gjennom og send tilbud** for one offer or **Send svar** for the batch. The **Vedtak** and **Svar** columns show the separate board decision and applicant response. Open the candidate to review recent delivery history, edit unsent offers and follow account setup in **Organisasjon**. A queued welcome message does not confirm receipt.


### When email fails

Open the delivery alert in **Opptak**. Check the applicant, registered address, interview time and response deadline. Use **Prøv igjen** for a failed job after correcting the cause. For delayed mail, check the delivery history before trying again. Bifrost checks queued mail against the delivery service even when no callback arrives.

For a bounce or complaint, contact the applicant through a different verified channel. **Kopier lenke til Hugin** copies the sign-in link without applicant data. Share only this link. Copying it does not resend the email or mark it delivered. Applicants can read a decision in Hugin once the email has been queued, even if it later bounces. If the send job fails before queuing, retry it before directing the applicant to Hugin.

## Applications and availability

Each interviewer marks unavailable times as **Opptatt** in the ifinavet.no Google Calendar. In **Kalendere**, select the calendars the scheduler should check. Unblocked time is treated as available.

The **Søk nå** and **Administrer søknaden** links use the same outline button as **Les mer om Navet** on Midgard. The consent notice explains which administrators can read the application and how Navet uses it. Bifrost checks the admin or super-admin role for access to applications. Update those roles when board membership changes.

Applicants choose hours separately for each day and can add several intervals. **Ingen av tidene passer** flags the application for individual follow-up. After submission, the personal **Administrer søknaden** link on Midgard returns to Hugin even after the application deadline.

Cancelling an interview keeps the application active. Withdrawing removes it from the board’s active list and releases the interview. The applicant can submit again while the intake is open. Once a decision is queued or sent, withdrawal is unavailable.

## Following up and selecting candidates

Use **Mangler intervjutid** for people without an interview. **Flest kan** shows when the most applicants have time, including manual starts between automatic slots. **Vis bare disse søkerne** filters the list and prefills the time in **Sett intervjutid**. This leaves the room and both interviewers blank. Check them before saving each draft. A cancelled interview requires a new agreement and stays outside this suggestion.

**Kontakt søker** opens an email draft. If a time falls outside the submitted hours or follows a cancellation, agree it directly before checking the confirmation box. **Sett intervjutid** saves a draft. **Godkjenn forslag** opens the invitation preview.

Only admissions administrators can read interview notes. Use them to compare applicants in **Utvelgelse**. The early note reminder permits interviews held ahead of schedule. Moving a candidate saves the decision immediately. Wait for **Alle endringer er lagret** before closing the tab. An offer requires its own saved draft. Before closing an intake, **Vis avlysninger** previews notices for future published interviews.

## Board notifications

The bot sends **#system** a link to interview planning when applications close. A deadline change suppresses a stale queued reminder. The bot also reminds the board on the last day before automatic deletion. Before ending the intake, check the names under **Tilbud uten svar**. Follow up before confirming because closure permanently removes the applications. A decline or missing reply never triggers automatic onboarding. Only create a manual account after confirming acceptance directly.

After cleanup, Slack reports closure and the count of unanswered offers. A separate notice links to **Organisasjon → Interne** with account totals. A ready account has an active membership, a created or verified Google account and a queued welcome email. This does not verify email receipt or Slack sign-in. Resolve incomplete setups in Bifrost. The bot reports completion when the last pending account is ready. No applicant names or addresses are included in these notices.
