# Board insight

The board (Styret) should be able to steer Navet from Bifrost without help. Done means board members open the board page by themselves during the semester and use it in board meetings.

## Decisions and the numbers that answer them

| When | Decision | Number that answers it |
| --- | --- | --- |
| Before applications open (June, December) | Price per product and number of dates | Revenue per semester against the same semester last year. Applications per open date last semester. |
| Application period | Is demand there? | Applications and distinct companies so far against the same point last semester. |
| Distribution | Which companies get dates, and who to call | Companies that paid before and have not applied this semester, with their past fill, attendance and satisfaction. |
| Distribution | Which students are missed | Reach per cohort against what applicants target (`targetDegrees`, `targetStudyPrograms`). |
| Mid-semester | Are events working? | Pooled fill and attendance of held events against the same semester last year. The weakest events this semester. |
| End of semester | What next semester brings | Booked revenue and pipeline by application status. Paying-company retention. |

## Board numbers

Each number shows the selected semester, the same semester last year and a trend over up to ten semesters.

| Number | Definition | Source | History |
| --- | --- | --- | --- |
| Revenue ex. VAT | Product snapshot price of published events that have started plus job listings, held and booked shown apart. Events after now are not counted until they start | `events.product`, `jobListings.product` | 10 semesters |
| Next semester | Confirmed and offer out (`offer_sent`, `new_date_requested`), each priced at the product price. Applications without an offer are not counted | `companyApplications`, `products` | From spring 2027 |
| Paying companies | Distinct companies with revenue, and the share of last semester's payers who paid again | Sales per company | 10 semesters |
| Applications per open date | Applications divided by `semesterDates` without `closedLabel` | `companyApplications`, `semesterDates` | From spring 2027 |
| Fill | Sum of registered divided by sum of seats, held events | `eventStats` | All events |
| Attendance | Sum of showed up divided by sum of registered, events with attendance recorded. Coverage shown beside it. | `eventStats` | All events |
| Students reached | Unique registrants divided by active students, per cohort and study programme. Shown only for the open semester, so closed and all-semester scopes have no reach panel and no comparison with last year | `eventStats.registrants`, `students` | Today's population only |
| Satisfaction | Pooled satisfaction and want-to-work from feedback reports | `feedbackReports` | Since feedback reports started |

Ratios are pooled (sum over sum), never an unweighted mean of per-company ratios.

## Plan

### Make the numbers right

These need no schema change.

- Leave unpublished events out of sales (`products/stats.ts`), and show held and booked revenue apart.
- Let the products window include next semester (`statsWindow` in `packages/shared/products/stats.ts`).
- Keep the snapshot price when re-tagging an event with the same product (`products/tagging.ts`).
- Count attendance as recorded only when most registered rows are marked (`engagement/stats.ts`).
- Use one autumn start month for events and semester planning.
- Leave companies that applied for next semester out of "Bør følges opp".
- Stop invoicing main sponsor events, since the sponsor deal covers them. Stats already count them as 0.

### Stop losing history

Each is an additive field or table.

- Store the price on applications and offers when they are made.
- Store a reason code when Navet rejects or a company declines.
- Keep the submit time on the application, and count unconfirmed applications before they are deleted.
- Store "Gi oss beskjed" interest submissions.
- Refuse to delete a semester that has applications.
- Store the billed price and order on job listings when an order is approved.

### Insight for Styret and internals

Insight is one page at `/insight`, open to every internal. A Semester select in the page header sets the scope, from våren 2024 (the first semester with usable data) to the open semester, which shows "hittil" figures against the same date last year. Five tabs share that scope.

- Oppmøte shows attendance per semester, how early students got a seat, how they got it, the two-day reminder, week in the semester, product, kull, food and repeat no-shows.
- Etterspørsel shows demand and fill per semester, unused seats and waitlists, with the same breakdowns.
- Studenter shows distinct and returning students, reach per kull and study programme for the open semester only, and satisfaction with how students heard about events.
- Bedrifter lists the companies to contact before next semester with the reasons, maps revenue against demand, and has a table of every company with application status, revenue, listings, demand, attendance, satisfaction, interest in working there and last event. The outbound rules are in `packages/shared/insight/companies.ts`.
- Inntekter shows revenue per semester excluding VAT by product, and the budget for next semester from confirmed applications, orders and pending offers on open dates.

The live strip with upcoming events and alerts sits above the tabs while the open semester is selected. The sales statistics left Products, which keeps the catalogue and a link to Inntekter. The guide, the "under utvikling" callout and the follow-up list are gone.

### Company page

`/companies/[id]` becomes a read view of revenue per semester, applications and offers, invoices, demand and attendance against the average, satisfaction and events. The edit form moves behind an edit action.

## Adoption check

PostHog page views (`site=bifrost`) count board members other than the owner who open `/insight`. Check on 2027-01-15, two weeks into the spring application period, and on 2027-03-01. The target is at least four board members in each of three separate weeks.
