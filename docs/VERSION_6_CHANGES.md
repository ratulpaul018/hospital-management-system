# Version 6: sign-ups that administrators approve

29 December 2026.

| Who | What happens |
|---|---|
| Patient | Signs up and gets in at once, as before |
| Doctor or staff | Chooses the role when signing up, confirms the email, and sees "Waiting for approval" until an administrator decides |
| Administrator | Sees the waiting people at the top of **Users** and in the notifications. Approves with an exact role (doctor, front desk, nurse or auditor) or rejects |
| Anyone else who wants to be admin | Not possible. The administrators are a fixed list |

**Rules to know**
- A rejected person can still use the account as a patient. An administrator can change the decision later with **Change role**.
- An approved doctor must still be linked to a doctor profile in **Clinic setup**.
- The role of an administrator cannot be given or taken away in the website. The list is `private.admin_emails` in the database. It starts as the administrators at the time of the update.
- Auditors now sign in under **Staff**, not **Admin**.
- Everyone who already had a role keeps it.
- Emails to administrators and applicants use the same n8n delivery as all other messages.

**How it is enforced:** the role lives only in the `users` table. What a person asks for at sign-up creates a request and nothing more. A database trigger refuses the admin role for any email outside the list, and any staff role for a sign-up that was not approved.
