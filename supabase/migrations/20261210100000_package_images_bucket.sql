-- Public bucket for theme package images uploaded in the admin package builder.
-- No storage.objects policies are needed: the server uploads with the service role,
-- and the bucket is public so the images are readable by URL (same as feed-card-images).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'package-images',
  'package-images',
  true,
  5242880,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO NOTHING;
