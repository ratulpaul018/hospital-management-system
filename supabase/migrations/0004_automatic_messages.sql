-- Texts for the messages that n8n delivers from version 3 on. {site} is the website's address.
-- Existing data is not changed. Like all messages, these contain no symptoms, results or medicines.
insert into notification_templates (event_type, language, subject, body, approved) values
('appointment_moved','en','Appointment moved: {when}',E'Hello {name},\n\nYour appointment with {doctor} has moved to {when}. Serial number: {serial}.\n\nTo change it, sign in: {site}/app/appointments',true),
('appointment_moved','bn','অ্যাপয়েন্টমেন্টের সময় পরিবর্তন: {when}',E'প্রিয় {name},\n\n{doctor}-এর সাথে আপনার অ্যাপয়েন্টমেন্টের নতুন সময় {when}। সিরিয়াল নম্বর: {serial}।\n\nপরিবর্তন করতে সাইন ইন করুন: {site}/app/appointments',true),
('doctor_unavailable','en','Please choose a new time for your appointment',E'Hello {name},\n\n{doctor} is not available on {when}, so your appointment cannot take place at that time. We are sorry.\n\nPlease choose a new time: {site}/app/appointments\n\nThe front desk can also help you.',true),
('doctor_unavailable','bn','অ্যাপয়েন্টমেন্টের জন্য নতুন সময় বেছে নিন',E'প্রিয় {name},\n\n{when}-এ {doctor} উপস্থিত থাকবেন না, তাই ওই সময়ে আপনার অ্যাপয়েন্টমেন্ট হবে না। আমরা দুঃখিত।\n\nনতুন সময় বেছে নিন: {site}/app/appointments\n\nফ্রন্ট ডেস্কও আপনাকে সাহায্য করতে পারে।',true),
('appointment_missed','en','You missed your appointment',E'Hello {name},\n\nYou did not come to your appointment with {doctor} on {when}.\n\nYou can book a new time here: {site}/doctors',true),
('appointment_missed','bn','আপনি অ্যাপয়েন্টমেন্টে আসেননি',E'প্রিয় {name},\n\n{when}-এ {doctor}-এর সাথে আপনার অ্যাপয়েন্টমেন্ট ছিল, কিন্তু আপনি আসেননি।\n\nনতুন সময় বুক করুন: {site}/doctors',true),
('intake_reminder','en','Please fill in your form before the visit',E'Hello {name},\n\nYour appointment with {doctor} is on {when}. Please fill in the intake form before you come: {site}/app/intake',true),
('intake_reminder','bn','ভিজিটের আগে ফর্মটি পূরণ করুন',E'প্রিয় {name},\n\n{when}-এ {doctor}-এর সাথে আপনার অ্যাপয়েন্টমেন্ট রয়েছে। আসার আগে ইনটেক ফর্মটি পূরণ করুন: {site}/app/intake',true),
('report_ready','en','A new report is ready',E'Hello {name},\n\nThe clinic has shared a new report with you. Sign in to open it: {site}/app/records',true),
('report_ready','bn','নতুন রিপোর্ট প্রস্তুত',E'প্রিয় {name},\n\nক্লিনিক আপনার সাথে একটি নতুন রিপোর্ট শেয়ার করেছে। দেখতে সাইন ইন করুন: {site}/app/records',true),
('new_message','en','You have a new message from the clinic',E'Hello {name},\n\nThe clinic has sent you a message. Sign in to read it: {site}/app/messages',true),
('new_message','bn','ক্লিনিক থেকে নতুন বার্তা',E'প্রিয় {name},\n\nক্লিনিক আপনাকে একটি বার্তা পাঠিয়েছে। পড়তে সাইন ইন করুন: {site}/app/messages',true),
('rate_visit','en','How was your visit?',E'Hello {name},\n\nThank you for visiting {doctor}. You can rate your visit here: {site}/app/appointments',true),
('rate_visit','bn','আপনার ভিজিট কেমন ছিল?',E'প্রিয় {name},\n\n{doctor}-এর কাছে আসার জন্য ধন্যবাদ। আপনার ভিজিটের রেটিং দিন: {site}/app/appointments',true);
