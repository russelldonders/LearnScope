-- What a learner's own (custom) skill means, in one short line -- "Dutch:
-- the Dutch language: speaking, listening, reading and writing" -- so every
-- AI feature (level descriptions, knowledge checks, interviews, baseline,
-- validation, goals and suggestions) reads the skill the same way rather than
-- each guessing from the bare name ("Dutch" as the language in one place and
-- "going Dutch" in another). A skill in the shared library uses the library
-- entry's own description instead, so this is only read for custom skills.
-- The learner writes it (or picks it when the name could mean more than one
-- thing); the AI only fills an empty one, and the learner can change it.
--
-- Not destructive: one nullable column, no existing data changed; the
-- skills table's existing RLS covers it. Rollback: drop the column.

alter table public.skills
  add column description text
    check (description is null or char_length(trim(description)) between 1 and 300);

comment on column public.skills.description is
  'What a custom skill means, read by every AI feature so they interpret the name the same way. Library skills use skill_library.description instead.';
