-- =============================================================================
-- Migration 003: Storage Buckets and Object Policies
-- Samsung Wholesale Platform — Boadel Mobile Wholesale
--
-- Six buckets are created:
--   Public read:  device-images, device-videos, editorial-images, site-assets
--   Admin only:   quotation-pdfs, import-files
--
-- Storage policies call public.admin_role() (defined in 002_rls_policies.sql)
-- rather than auth.admin_role() — migrations cannot create functions in the
-- auth schema.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Create buckets
-- ---------------------------------------------------------------------------

-- Public product images served on the catalogue
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'device-images',
  'device-images',
  true,
  10485760,  -- 10 MB
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
);

-- Product demo/promotional videos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'device-videos',
  'device-videos',
  true,
  104857600,  -- 100 MB
  array['video/mp4', 'video/webm', 'video/quicktime']
);

-- Generated quotation PDFs (sensitive — admin + buyer access only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'quotation-pdfs',
  'quotation-pdfs',
  false,
  20971520,  -- 20 MB
  array['application/pdf']
);

-- Stock intake CSV / Excel import uploads (admin only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'import-files',
  'import-files',
  false,
  52428800,  -- 50 MB
  array[
    'text/csv',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
);

-- Blog article featured images
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'editorial-images',
  'editorial-images',
  true,
  10485760,  -- 10 MB
  array['image/jpeg', 'image/png', 'image/webp']
);

-- Sitemap XML, robots.txt, OG images, and other public static assets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'site-assets',
  'site-assets',
  true,
  10485760,  -- 10 MB
  array[
    'application/xml',
    'text/xml',
    'text/plain',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/svg+xml',
    'image/x-icon'
  ]
);

-- =============================================================================
-- Storage Object Policies
-- =============================================================================

-- ---------------------------------------------------------------------------
-- device-images — public read; admin write
-- ---------------------------------------------------------------------------
create policy "public_read_device_images"
  on storage.objects for select
  using (bucket_id = 'device-images');

create policy "admin_write_device_images"
  on storage.objects for insert
  with check (
    bucket_id = 'device-images'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

create policy "admin_delete_device_images"
  on storage.objects for delete
  using (
    bucket_id = 'device-images'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

-- ---------------------------------------------------------------------------
-- device-videos — public read; admin write
-- ---------------------------------------------------------------------------
create policy "public_read_device_videos"
  on storage.objects for select
  using (bucket_id = 'device-videos');

create policy "admin_write_device_videos"
  on storage.objects for insert
  with check (
    bucket_id = 'device-videos'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

create policy "admin_delete_device_videos"
  on storage.objects for delete
  using (
    bucket_id = 'device-videos'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

-- ---------------------------------------------------------------------------
-- editorial-images — public read; admin write
-- ---------------------------------------------------------------------------
create policy "public_read_editorial_images"
  on storage.objects for select
  using (bucket_id = 'editorial-images');

create policy "admin_write_editorial_images"
  on storage.objects for insert
  with check (
    bucket_id = 'editorial-images'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

create policy "admin_delete_editorial_images"
  on storage.objects for delete
  using (
    bucket_id = 'editorial-images'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

-- ---------------------------------------------------------------------------
-- site-assets — public read; admin write
-- ---------------------------------------------------------------------------
create policy "public_read_site_assets"
  on storage.objects for select
  using (bucket_id = 'site-assets');

create policy "admin_write_site_assets"
  on storage.objects for insert
  with check (
    bucket_id = 'site-assets'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

create policy "admin_update_site_assets"
  on storage.objects for update
  using (
    bucket_id = 'site-assets'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

-- ---------------------------------------------------------------------------
-- quotation-pdfs — admin read + write; generated by service role (pdf-generator)
-- ---------------------------------------------------------------------------
create policy "admin_read_quotation_pdfs"
  on storage.objects for select
  using (
    bucket_id = 'quotation-pdfs'
    and public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin')
  );

create policy "admin_write_quotation_pdfs"
  on storage.objects for insert
  with check (
    bucket_id = 'quotation-pdfs'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

-- Service-role key (used by pdf-generator Edge Function) bypasses RLS so
-- it can write PDFs without needing an admin JWT.

-- ---------------------------------------------------------------------------
-- import-files — admin read + write only
-- ---------------------------------------------------------------------------
create policy "admin_read_import_files"
  on storage.objects for select
  using (
    bucket_id = 'import-files'
    and public.admin_role() in ('Viewer', 'Editor', 'Approver', 'Super Admin')
  );

create policy "admin_write_import_files"
  on storage.objects for insert
  with check (
    bucket_id = 'import-files'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );

create policy "admin_delete_import_files"
  on storage.objects for delete
  using (
    bucket_id = 'import-files'
    and public.admin_role() in ('Editor', 'Approver', 'Super Admin')
  );
