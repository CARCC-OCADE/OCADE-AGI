-- Snapshot of supabase_migrations.schema_migrations, production project sazhgaisyhkdbrooycdv (read-only copy, not a deployment)
-- version: 20260910005245
-- name: support_article_publishing
-- ---- BEGIN STATEMENTS ----
CREATE TABLE IF NOT EXISTS public.ocade_support_articles (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$'),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  summary text NOT NULL CHECK (length(btrim(summary)) BETWEEN 1 AND 500),
  category text NOT NULL,
  body text[] NOT NULL CHECK (cardinality(body) BETWEEN 1 AND 60),
  keywords text[] NOT NULL DEFAULT '{}',
  status text NOT NULL CHECK (status IN ('draft', 'published')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.ocade_support_article_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL,
  title text NOT NULL,
  summary text NOT NULL,
  category text NOT NULL,
  body text[] NOT NULL,
  keywords text[] NOT NULL DEFAULT '{}',
  status text NOT NULL CHECK (status IN ('draft', 'published')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS ocade_support_article_revisions_slug_idx
  ON public.ocade_support_article_revisions (slug, created_at DESC);

ALTER TABLE public.ocade_support_articles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ocade_support_article_revisions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ocade_support_articles_public_read ON public.ocade_support_articles;
CREATE POLICY ocade_support_articles_public_read
  ON public.ocade_support_articles FOR SELECT TO anon, authenticated
  USING (status = 'published');

DROP POLICY IF EXISTS ocade_support_articles_admin_read ON public.ocade_support_articles;
CREATE POLICY ocade_support_articles_admin_read
  ON public.ocade_support_articles FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

DROP POLICY IF EXISTS ocade_support_article_revisions_admin_read
  ON public.ocade_support_article_revisions;
CREATE POLICY ocade_support_article_revisions_admin_read
  ON public.ocade_support_article_revisions FOR SELECT TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'));

REVOKE ALL ON TABLE public.ocade_support_articles FROM anon, authenticated;
REVOKE ALL ON TABLE public.ocade_support_article_revisions FROM anon, authenticated;
GRANT SELECT ON TABLE public.ocade_support_articles TO anon, authenticated;
GRANT SELECT ON TABLE public.ocade_support_article_revisions TO authenticated;

CREATE OR REPLACE FUNCTION public.ocade_save_support_article(
  p_slug text,
  p_title text,
  p_summary text,
  p_category text,
  p_body text[],
  p_keywords text[],
  p_status text,
  p_note text DEFAULT ''
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Only an administrator may publish help content.';
  END IF;
  IF p_category NOT IN (
    'getting-started', 'account-and-sign-in', 'sync-and-devices', 'offline-intelligence',
    'privacy-and-data', 'billing-and-plans', 'security', 'computer-control'
  ) THEN
    RAISE EXCEPTION 'That is not a Help Center category.';
  END IF;
  PERFORM public.ocade_require_recent_strong_auth('changing what the Help Center says');

  INSERT INTO public.ocade_support_articles AS current (
    slug, title, summary, category, body, keywords, status, updated_at, updated_by
  )
  VALUES (
    p_slug, btrim(p_title), btrim(p_summary), p_category,
    p_body, COALESCE(p_keywords, '{}'), p_status, now(), auth.uid()
  )
  ON CONFLICT (slug) DO UPDATE
    SET title = EXCLUDED.title,
        summary = EXCLUDED.summary,
        category = EXCLUDED.category,
        body = EXCLUDED.body,
        keywords = EXCLUDED.keywords,
        status = EXCLUDED.status,
        updated_at = now(),
        updated_by = auth.uid();

  INSERT INTO public.ocade_support_article_revisions (
    slug, title, summary, category, body, keywords, status, note, created_by
  )
  VALUES (
    p_slug, btrim(p_title), btrim(p_summary), p_category,
    p_body, COALESCE(p_keywords, '{}'), p_status, COALESCE(btrim(p_note), ''), auth.uid()
  );

  RETURN 1;
END;
$$;

REVOKE ALL ON FUNCTION public.ocade_save_support_article(
  text, text, text, text, text[], text[], text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ocade_save_support_article(
  text, text, text, text, text[], text[], text, text) TO authenticated;