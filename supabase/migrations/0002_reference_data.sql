-- Reference data every installation needs. No patients, doctors or prices here.
insert into specialties (name, name_bn) values
 ('Dermatology','চর্মরোগ'),('General medicine','মেডিসিন'),('Cardiology','হৃদরোগ'),
 ('Gynecology','স্ত্রীরোগ'),('Pediatrics','শিশুরোগ');

insert into app_settings (key, value) values
 ('ai_enabled','true'),
 ('sla_minutes','{"emergency":5,"urgent":60}'),
 ('clinic','{"name":"HealthCare AI","phone":"","address":"","emergency_number":"999"}');

insert into notification_templates (event_type, language, subject, body, approved) values
('patient_registered','en','Welcome to {clinic}','Hello {name},\n\nYour {clinic} account is ready. You can book visits and message the clinic from your dashboard.',true),
('patient_registered','bn','{clinic}-এ স্বাগতম','প্রিয় {name},\n\nআপনার {clinic} অ্যাকাউন্ট প্রস্তুত। ড্যাশবোর্ড থেকে অ্যাপয়েন্টমেন্ট নিতে ও ক্লিনিকে বার্তা পাঠাতে পারবেন।',true),
('appointment_confirmed','en','Appointment confirmed: {when}','Hello {name},\n\nYour appointment with {doctor} is confirmed for {when}. Serial number: {serial}.\n\nTo change it, sign in to your dashboard.',true),
('appointment_confirmed','bn','অ্যাপয়েন্টমেন্ট নিশ্চিত: {when}','প্রিয় {name},\n\n{doctor}-এর সাথে আপনার অ্যাপয়েন্টমেন্ট {when}-এ নিশ্চিত হয়েছে। সিরিয়াল নম্বর: {serial}।\n\nপরিবর্তন করতে ড্যাশবোর্ডে সাইন ইন করুন।',true),
('appointment_cancelled','en','Appointment cancelled','Hello {name},\n\nYour appointment with {doctor} on {when} has been cancelled.',true),
('appointment_cancelled','bn','অ্যাপয়েন্টমেন্ট বাতিল','প্রিয় {name},\n\n{doctor}-এর সাথে {when}-এর অ্যাপয়েন্টমেন্ট বাতিল করা হয়েছে।',true),
('appointment_reminder','en','Reminder: appointment {when}','Hello {name},\n\nThis is a reminder of your appointment with {doctor} on {when}. Serial number: {serial}.',true),
('appointment_reminder','bn','রিমাইন্ডার: অ্যাপয়েন্টমেন্ট {when}','প্রিয় {name},\n\n{doctor}-এর সাথে {when}-এ আপনার অ্যাপয়েন্টমেন্ট রয়েছে। সিরিয়াল নম্বর: {serial}।',true),
('follow_up_reminder','en','Time to book your follow-up visit','Hello {name},\n\n{doctor} asked to see you again around {when}. Please book a time from your dashboard.',true),
('follow_up_reminder','bn','ফলো-আপ ভিজিট বুক করুন','প্রিয় {name},\n\n{doctor} আপনাকে {when}-এর দিকে আবার দেখতে চেয়েছেন। ড্যাশবোর্ড থেকে সময় বুক করুন।',true),
('staff_task','en','New task: {title}','A new task is waiting in the staff dashboard: {title}.',true),
('escalation_alert','en','[{urgency}] Clinical case #{ref} needs a clinician','Case #{ref} ({urgency}) is waiting. Respond before {when}. Open the escalation dashboard for details. Patient details are not included in this message.',true);
update notification_templates set body = replace(body, '\n', E'\n');
