# CrewON AI office roles

Use the [Marblism role model](https://help.marblism.com/en/articles/17217749-getting-started-with-marblism) as inspiration, not as an external dependency. Give each role its own setup, working queue, and permission boundaries in AI Bots. Use common company/customer/job records only when the role is authorised to see them.

## Email Responder
- Keep provider secrets server-side. The current signed Resend inbound path expects RESEND_API_KEY and RESEND_WEBHOOK_SECRET; outbound needs RESEND_FROM_EMAIL with a verified sender. Establish whether a dedicated receiving/forwarding address or an approved mailbox connector is the right route before configuring an actual mailbox.
- Begin with a fictional inbox and an isolated staging deployment. Leave automatic sending disabled in staging. Send one inbound test message, verify threading and one pending draft, edit it, explicitly approve the reply to the test inbox, and check provider delivery/failure receipts. Replay the inbound event and verify it neither duplicates the thread nor sends another reply.
- Only one active, same-company Email Responder supplies instructions and training to the pilot drafts. If none or more than one is active, keep the message for handling and do not generate a reply. The inbound mailbox itself is still a single-company pilot; verify recipient-to-company routing before any SaaS rollout.

## Marketing Assistant
- Use the existing review queue for customer review requests and job follow-ups first. Verify preview, editing, exact recipients, approval, opt-outs and delivery state with fictional data.
- Next add separate role-specific workspaces for scheduled social post drafts and opted-in email campaigns. Keep brand voice and templates separate from inbox replies. Do not connect marketing accounts, upload audiences, enable schedules or publish without the owner's approval.
- AI Bots working queues and the Control Centre's approval prompts should link to the same underlying drafts, not copy or regenerate them.
