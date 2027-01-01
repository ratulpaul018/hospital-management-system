# Version 8: messaging, privacy and hospital dashboards

2 January 2027. Made from six prompts, in this order: 1, 2A, 2B-1, 2B-2, 2B-3, 3.

| Who | What is new |
|---|---|
| Everyone | One bell for notifications. The menu shows which dashboard is open, above the email. Sign out is immediate. Long hospital names wrap instead of being cut |
| Patient | Chooses who may write to them. Chooses what the AI assistant remembers, and can clear it. The chosen booking date is easy to read in light and dark |
| Doctor | Chooses a hospital at sign-up. Sees upcoming confirmed visits. Writes to staff, administrators and other doctors |
| Staff | Filters visits by doctor. Writes to doctors, staff and administrators by choosing a role first. Reads the knowledge base without editing it |
| Hospital manager | A dashboard page for their own hospital |
| Administrator | A dashboard page for every hospital. Edits opening hours. Sees old undelivered notifications. Compares and merges two records of one patient |

**Rules to know**
- Patients can never find or write to another patient. The list, the server and the database each refuse it.
- "Who can message you" applies to an account, not to the shared inbox of a hospital. A question that was asked can always be answered, and an emergency message always opens a case and shows 999.
- "My care team" leaves out administrators, and for clinic accounts also patients.
- Direct messages between clinic accounts are announced inside the website only, not by email.
- The assistant remembers only language, hospital, area and contact preference. There is no free text, so it cannot hold health information.
- Mobile numbers must be Bangladeshi: 11 digits starting with 01. An older number in another form must be corrected before a phone visit can be booked.
- A merge deletes nothing. The second record is hidden and points to the kept one; `patient_merges` lists every row that moved. Two records that both have a sign-in cannot be merged. If the kept record takes over a sign-in, it takes that account's identity check too, so the patient may have to verify again. If the two consents differ, "no" counts until the patient chooses again.
- Nurses still open prescriptions, reports and visit notes of their own hospital, as in version 7.

## Publishing

**Do not merge the pull request first.** Vercel publishes the website as soon as `main` changes, and the new website needs the new database and server. In this order:

1. Back up the database.
2. In the Supabase SQL Editor, run these files one at a time:
   `0010_doctor_hospital_and_hours.sql`, `0011_direct_messages.sql`, `0012_ai_memory.sql`, `0013_merge_patients.sql`.
   Version 7 keeps working after this step.
3. Deploy the server: `npm run deploy -- YOUR-PROJECT-REF`.
4. Merge the pull request. Vercel then publishes the website.

## A damaged doctor name

The website now shows "r. Adrita" as "Dr. Adrita". To correct the stored name as well, look first:

```sql
select id, full_name from doctors where full_name ~ '^(r\.|d\.|\.)\s*' or full_name ~* '^dr\.?\s+dr\.?\s';
```

If the list shows only names that are really damaged, correct them:

```sql
update doctors set full_name = 'Dr. ' || regexp_replace(full_name, '^((r\.|d\.|\.|[Dd][Rr]\.?)\s*)+', '')
where full_name ~ '^(r\.|d\.|\.)\s*' or full_name ~* '^dr\.?\s+dr\.?\s';
```
