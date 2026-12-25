# n8n workflows

Import the four `.json` files in this folder. Do not import anything from `old/`: those files are from earlier versions and do not work with version 3.

| File | What it does |
|---|---|
| `1-deliver-notifications.json` | Sends every message and reports the result to the dashboard |
| `2-hourly-health-check.json` | Emails you when something is wrong |
| `3-daily-summary.json` | Emails you the clinic's numbers at 8:00 AM, Dhaka time |
| `4-workflow-error-alert.json` | Emails you when workflow 1, 2 or 3 breaks |

**First update the backend.** The live site needs the version 3 database file and backend (step 9 of the [deployment guide](../DEPLOYMENT_GUIDE.md)). You can do parts A to C before that.

## A. Make one secret

It is a long password that only n8n and Supabase know. In PowerShell run:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Save the result in a password manager. Never send it to anyone.

## B. Import the files

For each of the four files:

1. In n8n, create a new workflow.
2. Open the menu with three dots at the top right, choose **Import from file**, and pick the file.
3. Save it.

## C. Fill in the settings

**Two credentials.** Open the step, choose **Create new credential**, and reuse the same one everywhere else.

| Credential | Type | Value | Used in |
|---|---|---|---|
| HMS shared secret | Header Auth | Name: `X-HMS-Secret`. Value: the secret from part A | Workflow 1: **New messages** and **Report result**. Workflows 2 and 3: **Get counts** |
| Clinic Gmail | Gmail OAuth2 | Press **Sign in with Google** and choose the clinic's Gmail account | Every step that sends an email |

**The step called Settings**, in each workflow:

| Workflow | Fill in |
|---|---|
| 1 | `test_email`: your own address. Leave `test_mode` as `true` |
| 2, 3 and 4 | `alert_email`: who gets the alerts. Separate several addresses with commas |

`api_url` is already filled in.

**Error alerts.** Publish workflow 4 first. Then in workflows 1, 2 and 3 open the three-dot menu, **Settings**, and choose **HMS 4 - Workflow error alert** as the error workflow.

Then publish workflows 1, 2 and 3.

## D. Connect Supabase

1. In workflow 1 open **New messages** and copy the **Production URL**. It ends in `/webhook/hms-notifications`.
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
3. When everything works and the checklist in part D of the deployment guide is done, set `test_mode` to `false` in workflow 1 and publish it again. From then on patients get the emails.

## If something does not work

| What you see on the Automation page | What to do |
|---|---|
| Messages stay "pending" | `N8N_WEBHOOK_URL` is missing in Supabase, or the schedule is not running |
| "n8n answered with error 403" | The secret in n8n and in Supabase is not the same |
| "n8n answered with error 404" | Workflow 1 is not published, or the address is the test URL and not the production URL |
| "test_email is empty in Settings" | Fill in `test_email` in workflow 1 and publish it again |
| "n8n accepted it but never reported a result" | Check the credential in the step **Report result** |
| "sms is not set up in n8n" | SMS comes later. Keep `SMS_ENABLED` at `false` in Supabase |

n8n does not keep the content of messages it has sent. When a run breaks, n8n keeps that run, including names and addresses, so that you can find the cause.
