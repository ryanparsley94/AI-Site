# CrewON: AI Control Centre and Dispatch Map

## Control Centre
Use the screen to answer what to do next, not to show another list of statistics. Start with a single inline, dismissible suggestion for a missed enquiry or overdue invoice. It is based on successfully loaded records and opens the relevant screen without sending or changing anything. Do not show missing data as a zero or claim the AI took action.

Next, let the scheduler and authenticated assistant surface grounded suggestions such as a conflicting booking, an unassigned visit, or a quote due for follow-up. Add a review card with the exact record, reason, proposed change, and confirm/cancel. Carry original record revisions into confirmation so outdated suggestions cannot move appointments or send messages. No automatic scheduling, customer messages, status changes, or tracking based on a model's suggestion. Never interrupt an engineer while driving.

## Dispatch Map
1. Start with a dispatcher-only map and accessible list using existing scheduled jobs. Verify tenant and role server-side. One-tap filters: today, engineer, unassigned, job status. Selecting a pin opens the exact job. Stage with fictional addresses and GPS only. Keep jobs with missing or ambiguous coordinates visible in a Needs location list; never invent a pin. Allow manual confirmation of a job pin. Choose and approve a map provider before transmitting customer addresses for geocoding; do not put customer names in requests.
2. Add a provider-neutral location feed for work phones or authorised fleet trackers. Link a device/vehicle to a verified engineer on duty. Use tenant-scoped connector credentials, server-side location access checks and audit events. Display source, accuracy, last update and distinguish fresh/stale/offline. No provider is selected or connected. Do not infer that a vehicle is the engineer if no driver is assigned.
3. Restrict tracking to work purposes and visible on-duty sessions; provide a clear off-duty/private-use control, hide positions when off duty, and start with last position rather than route history. Review worker notice, access and retention before enabling live tracking. [ICO worker and vehicle monitoring guidance](https://ico.org.uk/media/for-organisations/uk-gdpr-guidance-and-resources/employment/monitoring-workers-1-0.pdf#page=36).
4. After those gates pass, the assistant can suggest eligible nearby engineers using verified, fresh data and explain why. A dispatcher approves any dispatch or reschedule. No customer-facing sharing of engineer locations by default.

## Acceptance
- No cross-company job, address, engineer or tracker appears in a map or response.
- Loading error, no scheduled jobs, unmapped jobs, stale fixes and off-duty states are distinct and readable.
- No live geocoding, tracking credentials, worker data, map subscriptions or production changes until approved. Test with two fictional companies and a phone-sized browser first.
