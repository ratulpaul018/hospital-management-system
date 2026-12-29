# Version 5: what was fixed and what is still open

29 December 2026. Combines Mim's and Adrita's fixes and closes the remaining bugs from the files in `prompt for version 5`.

| File | Fixed in version 5 | Still open |
|---|---|---|
| Staff guide, phase 1 | All reported items (Adrita), plus: New appointment explains the next step, clear role names, times and Banglish answers in the chat | Deleting the "ZZ TEST" patients, which needs the owner's yes |
| Staff guide, phase 2 | None, these are new features | Walk-ins, payments and receipts, editing patients, merging duplicates |
| Patient bugs | Notifications, booking inside the workspace, intake status, cancel with undo, clear form messages (Mim), plus: warning when the emergency contact is the patient's own number | The old error in chat, messages and identity code did not happen again in testing. If it returns, it now shows a reference code |
| Doctor bugs and prompt | Check-in, no-show, complete, visit reason and phone, message to a chosen patient, hand back a case, follow-up page, clickable overview, profile, leave, password, patient summary, documents managed by administrators | Ordering reports, profile photo |
| Admin bugs and guide | Role check at sign-in, staff and patients separated, plain audit log with sign-ins and filters, opening hours and closed days, loading and Cancel buttons, notification filters and pages, AI switch in Settings, doctor count, clearer overview | Merging duplicates, resending invitations, list of sessions, audit export, revenue reports. n8n must be repaired in n8n itself |
| Bug report, 26 December | Role check, sign-in opens the overview, no unfinished Google button | n8n error 404, as above |
| Page design, version 6 | Not started | Planned for version 6 |

Bangla now covers the overview, escalations, messages, knowledge, users, audit log, automation, follow-ups and settings pages. Clinic setup, the visit page and parts of the patient record are still in English.

**New rules to know**
- Nobody can book on a closed day. Friday is closed at the start; change it in Clinic setup.
- Only administrators add, change and archive knowledge documents. A doctor can approve them. Nobody approves their own document.
- Administrators see only the last four digits of phone numbers in the patient list.
- The assistant's red-flag rules are unchanged.

**Tested on a local copy with demo data:** 76 end-to-end tests, 126 safety tests, and the main steps in a browser for the doctor and administrator accounts, also at phone width. For the patient, front desk and nurse accounts the main pages were opened and loaded without errors, but not every button was clicked.
