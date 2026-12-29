-- Version 5, 29 December 2026. Run this before deploying the matching backend. Existing data is not changed.

-- Opening hours and weekly closed days (0 = Monday ... 4 = Friday ... 6 = Sunday), edited in Clinic setup.
insert into app_settings (key, value) values ('hours', '{"closed_days":[4],"open":"09:00","close":"20:00"}') on conflict (key) do nothing;
