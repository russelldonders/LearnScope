-- When the learner chose "Hide this list" on Home's Getting started list.
-- Kept on the profile, not in the browser, so the choice follows the account
-- to every device. Same pattern as current_role_banner_dismissed_at.
-- Nullable, no data changes; read through get_my_profile (select *), and
-- written by the learner under the existing profiles UPDATE grant and policy.
alter table public.profiles add column getting_started_hidden_at timestamptz;
