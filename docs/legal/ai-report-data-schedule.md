# In-App AI Reports — Data-Handling Schedule Supplement

Reporting is optional. This supplement applies when the Vaenyx reporting service accepts the report and returns a receipt, starting with notice version 3.3. The service does not accept reports while disabled.

| Item | Handling |
| --- | --- |
| Trigger and source | You choose a category and tap Send Report. The form can include up to 500 characters that you type. |
| Information received | Category, optional text, randomly generated report reference, notice version, form language and received time. The service briefly stores a keyed digest of the connection address for rate limiting. Cloudflare receives ordinary request metadata as described in the main Schedule. |
| Account linkage | The report form does not send an account identifier, credentials, the chat prompt, the reply, attachments or other conversation history. Avoid identifying anyone in the optional field. |
| Purpose | Review harmful AI output, identify recurring safety problems and prevent abuse of the report form. |
| Recipients and locations | Vae Foundry Pty Ltd's authorised operators access the report queue. Cloudflare, Inc. processes the report in Workers and holds the queue in D1 on its international infrastructure. The primary database location is set by Cloudflare. See the main Schedule's Cloudflare data-processing entry. |
| Retention | A daily sweep clears the rate-limit identifiers once at least one day old and removes queue records once at least 30 days old. Cloudflare's D1 point-in-time recovery can retain earlier database versions for up to 30 more days under its plan limits. If a report becomes a complaint or compliance case, the applicable records are governed by the main Schedule's complaints and legal-hold rules. |
| Privacy contact | Contact hello@vaenyx.ai to raise a privacy issue or ask about access, correction or deletion. Keep your report reference if you want to identify your submission later. |

See the [Privacy Policy](privacy-policy.md) and the [Current Implementation and Data-Handling Schedule](implementation-status.md).
