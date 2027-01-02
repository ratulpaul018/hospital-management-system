# Version 9: directory, reminders, assistant button and privacy

2 January 2027. Free to run: no paid API keys.

| Who | What is new |
|---|---|
| Everyone | Top bar with Home, Doctors & hospitals, Services, FAQ, About, Contact and Feedback. Privacy policy and terms. A message button at the bottom right that opens the assistant, with voice typing in Bangla or English |
| Visitors | A directory of 10 hospitals with their appointment numbers. Information only, no online booking |
| Patients | Chooses a chamber visit or an online appointment. Adds medicines from a paper prescription and gets reminders. Gives separate consent for health information, storage abroad and, under 18, a guardian's consent. Can switch extra emails off |
| Doctors | Medicine name suggestions in the prescription, and a link that opens DIMS. A morning email |
| Staff | A morning email |
| Administrators | A **Website** page for messages and the directory. Morning email and a storage warning |

## Rules to know
- Add a doctor to the directory only after the doctor or hospital agreed in writing. The page asks who agreed and when.
- Nothing is copied from DIMS, MedEx, hospital websites or other directories.
- Medicine suggestions are a short typed list of common generic names. Any name can still be typed.
- The assistant follows fixed rules. It does not use an AI company and does not give medical advice.
- Hospital entries come from the GOV.UK list of Bangladesh medical facilities (Open Government Licence v3.0). The numbers were copied from that list and not phoned.
- The privacy and terms text has not been checked by a lawyer. Use made-up patients until it has.

## To fill in
`frontend/lib/site.ts`: team members, contact details and the About text. Empty entries are not shown.

## Publishing
**Do not merge the pull request first.** In this order:
1. Back up the database.
2. Run `supabase/migrations/0015_version9.sql` in the SQL Editor. Version 8 keeps working after this step.
3. Deploy the server: `npm run deploy -- YOUR-PROJECT-REF`.
4. Merge the pull request. Vercel then publishes the website.
5. Optional: import `n8n/hms-hospital-automation.json` again (see `n8n/README.md`). The new reminders are sent without this.
