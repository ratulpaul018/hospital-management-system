# n8n workflow

Import one file: **`hms-hospital-automation.json`**. Do not import anything from `old/`.

It does five jobs. Each starts from its own step on the left:

| Starts with | What it does |
|---|---|
| **New messages** | Sends every message and reports the result to the dashboard |
| **Video request** | Makes, moves and removes the Google Meet link of a video appointment (optional) |
| **Every hour** | Emails you when something is wrong |
| **Every day at 8 AM** | Emails you the clinic's numbers, Dhaka time |
| **A workflow broke** | Emails you when a step in this workflow breaks |

**If you already imported the separate workflows (HMS 1 to HMS 5):** unpublish and delete them in n8n first. Otherwise the new one cannot use the same address, and you get some emails twice.

**First update the backend.** The live site needs the version 3 database files and backend (step 9 of the [deployment guide](../DEPLOYMENT_GUIDE.md)). You can do parts A to C before that.

## A. Make one secret

It is a long password that only n8n and Supabase know. In PowerShell run:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Save the result in a password manager. Never send it to anyone.

## B. Import the file

1. In n8n, create a new workflow.
2. Open the menu with three dots at the top right, choose **Import from file**, and pick `hms-hospital-automation.json`.
3. Save it.

## C. Fill in the settings

**1. The step called Settings:**

| Name | Value |
|---|---|
| `test_email` | Your own address. Test messages go here |
| `alert_email` | Who gets the alerts and the daily summary. Separate several addresses with commas |
| `test_mode` | Leave it as `true` for now |

`api_url` is already filled in.

**2. Two credentials.** Open a step, choose **Create new credential**, and choose the same one in the other steps.

| Credential | Type | Value | Steps |
|---|---|---|---|
| HMS shared secret | Header Auth | Name: `X-HMS-Secret`. Value: the secret from part A | **New messages**, **Video request**, **Report result**, **Get counts for the check**, **Get counts for the summary** |
| Clinic Gmail | Gmail OAuth2 | Press **Sign in with Google** and choose the clinic's Gmail account | **Send email**, **Email the problems**, **Email the summary**, **Email about the error** |

The three grey steps are switched off. Leave them for part F.

**3. Publish the workflow.**

## D. Connect Supabase

1. Open **New messages** and copy the **Production URL**. It ends in `/webhook/hms-notifications`.
2. In Supabase open **Edge Functions, Secrets** and add:

   | Name | Value |
   |---|---|
   | `N8N_WEBHOOK_URL` | The production URL |
   | `N8N_SHARED_SECRET` | The secret from part A |

3. Start the every-minute schedule, if it is not running yet. In the Supabase SQL Editor run:

   ```sql
   select private.connect_scheduler('https://lchzgkcciydvnbkfnhql.supabase.co');
   ```

## E. Test, then go live

1. Book a visit as a made-up patient. Within a minute an email reaches your `test_email`. The subject starts with `[TEST, for ...]`.
2. In the admin dashboard, **Automation** shows the message as delivered.
3. When everything works and the checklist in part D of the deployment guide is done, set `test_mode` to `false` in **Settings** and publish again. From then on patients get the emails.

## F. Video appointments (optional)

Until you do this, patients can choose the clinic or a phone call, but not video.

1. Open the grey step **Move event**, choose **Create new credential** (type Google Calendar OAuth2), press **Sign in with Google** and use the clinic's Google account. Choose the same credential in **Create event** and **Remove event**.
2. Right-click each of the three grey steps and choose **Activate**. Publish the workflow again.
3. Do not change the address in **Video request**. Supabase finds it by replacing the last part of `N8N_WEBHOOK_URL` with `hms-video-link`.
4. In Supabase, **Edge Functions, Secrets**, add `VIDEO_ENABLED` with the value `true`.
5. Book a video appointment as a made-up patient. Within two minutes an event called "Video appointment" is in the clinic's Google Calendar.

**During a call** the doctor presses **Join video call** in a browser that is signed in to the clinic's Google account, and lets the patient in. The patient may have to press "Ask to join" first. Try this once with two people before patients use it.

If no link can be made after three attempts, the front desk gets a task to phone the patient.

## If something does not work

| What you see | What to do |
|---|---|
| Messages stay "pending" | `N8N_WEBHOOK_URL` is missing in Supabase, or the schedule is not running |
| "n8n answered with error 403" | The secret in n8n and in Supabase is not the same |
| "n8n answered with error 404" | The workflow is not published, or the address is the test URL and not the production URL |
| "test_email is empty in Settings" | Fill in `test_email` and publish again |
| "n8n accepted it but never reported a result" | Check the credential in the step **Report result** |
| A task says "No video link for an appointment yet" | The three video steps are still grey, or the Google sign-in has expired |
| "Not sent: it was too late to be useful" | A medicine or call reminder could not be sent within 30 minutes, so it was dropped |
| "sms is not set up in n8n" | SMS comes later. Keep `SMS_ENABLED` at `false` in Supabase |

## Version 9 reminders

The server writes every reminder and n8n sends it, so the workflow you already run also sends the new ones:

| Who | Email |
|---|---|
| Patient | Medicine time (doctor's and self-added), visit in two hours, follow-up due and overdue, medicine course ending |
| Doctor | Morning list: today's visits, unsigned prescriptions, waiting questions |
| Staff | Morning list: today's visits at their hospital, open tasks, waiting questions |
| Administrator | Sign-ups and website messages waiting, database size, a warning from 350 MB |

Import the new file only to get the three new lines in the daily summary and the storage warning in the hourly check. After importing, fill in **Settings** and the credentials again, keep `test_mode` at `true` for the first test, then unpublish the old workflow before publishing the new one.

A normal Gmail account sends about 500 emails a day.

Because everything is in one workflow, unpublishing it stops all five jobs, including the health check that would warn you. The staff dashboards keep working.

n8n does not keep the content of messages it has sent. When a run breaks, n8n keeps that run, including names and addresses, so that you can find the cause.
