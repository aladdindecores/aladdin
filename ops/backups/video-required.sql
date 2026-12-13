-- The videos a backup covers, read from a database (the restore test's restored copy). snapshot-objects.py applies
-- the same rule to the dump; video-files.py decides which files each row requires.
select id, state, coalesce(revision::text, '-'), coalesce(nullif(array_to_string(renditions, ','), ''), '-'),
       case when has_poster then 't' else 'f' end, coalesce(size_bytes::text, '-')
from public.media_videos
where state in ('ready', 'processing', 'failed')
order by id;
