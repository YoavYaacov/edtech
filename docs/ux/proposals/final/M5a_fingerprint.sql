-- טביעת אצבע קריאה־בלבד (אין שינוי ואין החזרת מידע אישי: רק hash, ספירות ושמות אובייקטים). מריצים לפני ואחרי ההרצה היבשה; כל השורות חייבות להיות זהות.
-- שורה אחת: 'fixture_ids_left' חייבת להיות '0' (אין אף מזהה דמה באף טבלה). הבדל בשורת data/count של טבלת פעילות (answers, question_reveals, ...) מעיד על פעילות חיה בין שתי ההרצות, לא על ההרצה: ההרצה מקדימה בדיקה שאין פעילות, ולכן כדאי להריץ את הטביעה מיד לפני ומיד אחרי.
with tbls as (
  select c.oid, c.oid::regclass::text as t, n.nspname
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where c.relkind in ('r','p') and (n.nspname in ('public','private','auth') or n.nspname like 'teacherapp%')
)
select 'columns' k, md5(string_agg(table_schema||'.'||table_name||'.'||column_name||data_type||is_nullable||coalesce(column_default,''), '|' order by table_schema, table_name, column_name)) v
  from information_schema.columns where table_schema in ('public','private') or table_schema like 'teacherapp%'
union all select 'constraints', md5(string_agg(conrelid::regclass::text||conname||pg_get_constraintdef(oid), '|' order by conrelid::regclass::text, conname)) from pg_constraint where connamespace in ('public'::regnamespace,'private'::regnamespace)
union all select 'indexes', md5(string_agg(schemaname||indexname||indexdef, '|' order by schemaname, indexname)) from pg_indexes where schemaname in ('public','private')
union all select 'policies(+roles,permissive)', md5(string_agg(schemaname||tablename||policyname||permissive||roles::text||cmd||coalesce(qual,'')||coalesce(with_check,''), '|' order by schemaname, tablename, policyname)) from pg_policies where schemaname in ('public','private') or schemaname like 'teacherapp%'
union all select 'rls_flags', md5(string_agg(c.oid::regclass::text||c.relrowsecurity::text||c.relforcerowsecurity::text, '|' order by c.oid::regclass::text)) from pg_class c where c.relnamespace in ('public'::regnamespace,'private'::regnamespace) and c.relkind in ('r','p')
union all select 'triggers(+enabled, incl. auth.users)', md5(string_agg(tgrelid::regclass::text||tgname||tgenabled::text||pg_get_triggerdef(oid), '|' order by tgrelid::regclass::text, tgname)) from pg_trigger where not tgisinternal
union all select 'event_triggers(+enabled)', md5(coalesce(string_agg(evtname||evtevent||evtenabled::text||evtfoid::regproc::text, '|' order by evtname), '')) from pg_event_trigger
union all select 'functions(+acl,config)', md5(string_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')'||case when p.prokind in ('f','p') then pg_get_functiondef(p.oid) else '' end||coalesce(p.proacl::text,'')||coalesce(p.proconfig::text,''), '|' order by n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','private') or n.nspname like 'teacherapp%'
union all select 'table_grants(table+column)', md5(string_agg(c.oid::regclass::text||coalesce(c.relacl::text,'')||coalesce((select string_agg(a.attname||coalesce(a.attacl::text,''), ',' order by a.attname) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped and a.attacl is not null),''), '|' order by c.oid::regclass::text))
  from pg_class c where (c.relnamespace in ('public'::regnamespace,'private'::regnamespace) or c.relnamespace::regnamespace::text like 'teacherapp%') and c.relkind in ('r','p','v')
union all select 'schema_and_default_acl', md5(coalesce((select string_agg(nspname||coalesce(nspacl::text,''), '|' order by nspname) from pg_namespace where nspname in ('public','private','auth') or nspname like 'teacherapp%'),'')||coalesce((select string_agg(defaclnamespace::regnamespace::text||defaclrole::regrole::text||defaclobjtype::text||defaclacl::text, '|' order by 1) from pg_default_acl),''))
union all select 'sequences(last_value)', md5(coalesce((select string_agg(schemaname||'.'||sequencename||'='||coalesce(last_value::text,'null'), '|' order by schemaname, sequencename) from pg_sequences where schemaname in ('public','private','auth') or schemaname like 'teacherapp%'),''))
union all select 'ledger', md5(string_agg(version||name||applied_at::text, '|' order by version)) from private.applied_migrations
-- ספירות מדויקות לכל הטבלאות (לא n_live_tup), כולל auth.users
union all select 'count:'||t, (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s', t), false, true, '')))[1]::text from tbls
-- hash של תוכן כל הטבלאות באפליקציה (לא auth: נתוני כניסה משתנים מעצמם)
union all select 'data:'||t, md5(coalesce((xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(x::text, ''|'' order by x::text), '''')) as h from %s x', t), false, true, '')))[1]::text, '')) from tbls where nspname <> 'auth'
-- בדיקה מפורשת: אין אף מזהה דמה בשום טבלה (כולל auth.users). חייב להיות 0.
union all select 'fixture_ids_left', coalesce(sum(((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %s x where x::text like %L', t, '%00000000-0000-4000-8000-0000000000%'), false, true, '')))[1]::text)::int), 0)::text from tbls
order by 1;
