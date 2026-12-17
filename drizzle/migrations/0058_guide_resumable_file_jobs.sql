CREATE TABLE public.mend_file_jobs (
 source_id uuid PRIMARY KEY REFERENCES public.mend_sources(id) ON DELETE CASCADE,
 org_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
 stage text NOT NULL DEFAULT 'extract' CHECK(stage IN ('extract','embed','transcribe','done','failed','paused')),
 chunks_done integer NOT NULL DEFAULT 0, chunks_total integer NOT NULL DEFAULT 0,
 seconds_done double precision NOT NULL DEFAULT 0, seconds_total double precision NOT NULL DEFAULT 0,
 ai_seconds double precision NOT NULL DEFAULT 0,
 lease_until timestamptz, lease_token uuid, updated_at timestamptz NOT NULL DEFAULT now(),
 error text, request_ids jsonb, attempts integer NOT NULL DEFAULT 0
);
GRANT ALL ON public.mend_file_jobs TO service_role;
ALTER TABLE public.mend_file_jobs ENABLE ROW LEVEL SECURITY;
CREATE INDEX mend_file_jobs_pending ON public.mend_file_jobs(stage,updated_at);
CREATE OR REPLACE FUNCTION public.claim_mend_file_job(_source uuid,_org uuid,_token uuid) RETURNS SETOF public.mend_file_jobs LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 UPDATE public.mend_file_jobs j SET lease_until=now()+interval '10 minutes',lease_token=_token,updated_at=now()
 WHERE j.source_id=_source AND j.org_id=_org AND j.stage IN ('extract','embed','transcribe')
 AND (j.lease_until IS NULL OR j.lease_until<now()) AND EXISTS(SELECT 1 FROM public.mend_sources s WHERE s.id=j.source_id AND s.org_id=j.org_id AND s.status<>'indexed') RETURNING j.*
$$;
REVOKE ALL ON FUNCTION public.claim_mend_file_job(uuid,uuid,uuid) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_mend_file_job(uuid,uuid,uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.commit_mend_embedding_batch(_source uuid,_org uuid,_token uuid,_start integer,_total integer,_rows jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.mend_file_jobs; r jsonb; n integer;
BEGIN
 SELECT * INTO j FROM public.mend_file_jobs WHERE source_id=_source AND org_id=_org FOR UPDATE;
 IF j.lease_token IS DISTINCT FROM _token OR j.stage<>'embed' OR j.chunks_done<>_start OR NOT EXISTS(SELECT 1 FROM public.mend_sources WHERE id=_source AND org_id=_org AND status<>'indexed') THEN RETURN false; END IF;
 n:=jsonb_array_length(_rows);
 IF n<1 OR n>8 OR _start+n>_total THEN RAISE EXCEPTION 'Invalid indexing batch'; END IF;
 FOR r IN SELECT * FROM jsonb_array_elements(_rows) LOOP
 DELETE FROM public.mend_chunks WHERE source_id=_source AND chunk_index=(r->>'index')::integer;
 INSERT INTO public.mend_chunks(org_id,source_id,chunk_index,content,embedding,token_count) VALUES(_org,_source,(r->>'index')::integer,r->>'content',(r->>'embedding')::vector(3072),(r->>'tokens')::integer);
 END LOOP;
 UPDATE public.mend_file_jobs SET chunks_done=_start+n,chunks_total=_total,stage=CASE WHEN _start+n=_total THEN 'done' ELSE 'embed' END,lease_until=NULL,lease_token=NULL,updated_at=now(),error=NULL WHERE source_id=_source;
 UPDATE public.mend_sources SET chunk_count=_start+n,status=CASE WHEN _start+n=_total THEN 'indexed' ELSE 'processing' END,error=NULL,updated_at=now() WHERE id=_source AND org_id=_org AND status<>'indexed';
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.commit_mend_embedding_batch(uuid,uuid,uuid,integer,integer,jsonb) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commit_mend_embedding_batch(uuid,uuid,uuid,integer,integer,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.commit_mend_transcript_batch(_source uuid,_org uuid,_token uuid,_end double precision,_total double precision,_text text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE j public.mend_file_jobs;
BEGIN
 SELECT * INTO j FROM public.mend_file_jobs WHERE source_id=_source AND org_id=_org FOR UPDATE;
 IF j.lease_token IS DISTINCT FROM _token OR j.stage<>'transcribe' OR _end<=j.seconds_done OR NOT EXISTS(SELECT 1 FROM public.mend_sources WHERE id=_source AND org_id=_org AND status<>'indexed') THEN RETURN false; END IF;
 INSERT INTO public.mend_source_bodies(source_id,org_id,content) VALUES(_source,_org,_text) ON CONFLICT(source_id) DO UPDATE SET content=public.mend_source_bodies.content || E'\n\n' || EXCLUDED.content;
 UPDATE public.mend_file_jobs SET seconds_done=_end,seconds_total=_total,ai_seconds=ai_seconds+(_end-j.seconds_done),stage=CASE WHEN _end>=_total THEN 'embed' ELSE 'transcribe' END,lease_until=NULL,lease_token=NULL,updated_at=now(),error=NULL WHERE source_id=_source;
 UPDATE public.mend_sources SET updated_at=now(),error=NULL WHERE id=_source AND org_id=_org AND status<>'indexed';
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.commit_mend_transcript_batch(uuid,uuid,uuid,double precision,double precision,text) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.commit_mend_transcript_batch(uuid,uuid,uuid,double precision,double precision,text) TO service_role;