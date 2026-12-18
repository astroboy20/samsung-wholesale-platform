-- Migration 022: Allow application/json in the site-assets storage bucket
-- Required by the analytics-aggregate edge function which uploads daily JSON blobs.
UPDATE storage.buckets
SET allowed_mime_types = allowed_mime_types || '{application/json}'
WHERE name = 'site-assets'
  AND NOT (allowed_mime_types @> '{application/json}');
