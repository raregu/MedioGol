/*
  Tesoreros por serie y caja configurable de la liga.

  - league_treasurers.series: NULL = tesorero de toda la liga (como antes); un arreglo de series
    = solo esas series. Ve y registra únicamente lo de sus series.
  - league_treasurers.can_collect: además puede registrar y aprobar pagos de los equipos de
    sus series (lo mismo que un encargado de turno: no configura cobros ni anula).
  - leagues.cash_merge_series: true (por defecto) = la caja de la liga suma todo, con apartados
    por serie; false = cada serie es una caja aparte y la de la liga solo tiene lo general.
  - Funciones de la caja con filtro p_series. El tesorero de serie siempre queda filtrado.
  - Comprobantes: el tesorero de serie solo abre los de sus series (o los que él subió).
  - Hasta 15 tesoreros por liga (antes 5).

  Idempotente. Reemplaza league_cash_overview, league_cash_list y league_treasurer_add
  (nuevo parámetro al final); las llamadas existentes siguen funcionando.
*/

-- ============================== Columnas ==============================
ALTER TABLE public.league_treasurers ADD COLUMN IF NOT EXISTS series uuid[];
ALTER TABLE public.league_treasurers ADD COLUMN IF NOT EXISTS can_collect boolean NOT NULL DEFAULT false;
ALTER TABLE public.leagues ADD COLUMN IF NOT EXISTS cash_merge_series boolean NOT NULL DEFAULT true;

DO $$ BEGIN
  ALTER TABLE public.league_treasurers ADD CONSTRAINT league_treasurers_series_size
    CHECK (series IS NULL OR (cardinality(series) BETWEEN 1 AND 30));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_league_cash_series_day
  ON public.league_cash_movements (championship_id, occurred_on DESC, created_at DESC) WHERE championship_id IS NOT NULL;

-- ============================== Permisos ==============================
/*
  Series que puede ver quien llama en esta liga:
  NULL = todas (admin o tesorero de toda la liga); arreglo = solo esas; '{}' = ninguna.
*/
CREATE OR REPLACE FUNCTION public.league_cash_scope(p_league uuid)
RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_series uuid[]; v_found boolean;
BEGIN
  IF auth.uid() IS NULL OR p_league IS NULL THEN RETURN '{}'; END IF;
  IF public.can_manage_league(p_league) THEN RETURN NULL; END IF;
  SELECT true, t.series INTO v_found, v_series
  FROM league_treasurers t WHERE t.league_id = p_league AND t.user_id = auth.uid();
  IF NOT COALESCE(v_found, false) THEN RETURN '{}'; END IF;
  IF v_series IS NULL THEN RETURN NULL; END IF;
  -- Solo series que siguen siendo de la liga, en el orden de la liga
  RETURN COALESCE((
    SELECT array_agg(c.id ORDER BY c.display_order, c.series_name, c.name)
    FROM championships c WHERE c.league_id = p_league AND c.id = ANY (v_series)
  ), '{}');
END;
$$;

-- 'admin' | 'treasurer' (toda la liga) | 'series' (solo algunas series) | null
CREATE OR REPLACE FUNCTION public.league_cash_role(p_league uuid)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_scope uuid[];
BEGIN
  IF auth.uid() IS NULL OR p_league IS NULL THEN RETURN NULL; END IF;
  IF public.can_manage_league(p_league) THEN RETURN 'admin'; END IF;
  v_scope := public.league_cash_scope(p_league);
  IF v_scope IS NULL THEN RETURN 'treasurer'; END IF;
  IF cardinality(v_scope) > 0 THEN RETURN 'series'; END IF;
  RETURN NULL;
END;
$$;

/*
  Serie efectiva de una consulta: valida p_series y, para el tesorero de serie, usa su
  primera serie si no pidió ninguna. NULL = vista de toda la liga.
*/
CREATE OR REPLACE FUNCTION public.league_cash_series_for(p_league uuid, p_series uuid)
RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_scope uuid[] := public.league_cash_scope(p_league);
BEGIN
  IF public.league_cash_role(p_league) IS NULL THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF p_series IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM championships WHERE id = p_series AND league_id = p_league) THEN
      RAISE EXCEPTION 'La serie no pertenece a esta liga' USING ERRCODE = '22023';
    END IF;
    IF v_scope IS NOT NULL AND NOT (p_series = ANY (v_scope)) THEN
      RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
    END IF;
    RETURN p_series;
  END IF;
  IF v_scope IS NOT NULL THEN RETURN v_scope[1]; END IF;
  RETURN NULL;
END;
$$;

-- Cobros de los equipos: + tesoreros con permiso de cobrar en esa serie
CREATE OR REPLACE FUNCTION public.can_collect_championship_payments(p_championship_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT public.can_manage_championship_payments(p_championship_id)
      OR EXISTS (
        SELECT 1 FROM shift_manager_assignments s
        WHERE s.championship_id = p_championship_id AND s.user_id = auth.uid() AND s.is_active
      )
      OR EXISTS (
        SELECT 1 FROM championships c
        JOIN league_treasurers t ON t.league_id = c.league_id
        WHERE c.id = p_championship_id AND t.user_id = auth.uid() AND t.can_collect
          AND (t.series IS NULL OR c.id = ANY (t.series))
      );
$$;

-- ============================== Lectura ==============================
DROP FUNCTION IF EXISTS public.league_cash_overview(uuid, date, date);

/*
  Resumen del período [p_from, p_to] de la liga completa (p_series NULL) o de una serie.
  Vista de liga con cash_merge_series = false: solo los movimientos generales (sin serie).
  'series_balances' (solo admin y tesorero de toda la liga, en la vista de liga): saldo de cada
  serie, lo que deben sus equipos y sus tesoreros.
*/
CREATE OR REPLACE FUNCTION public.league_cash_overview(p_league uuid, p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_series uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_series uuid := public.league_cash_series_for(p_league, p_series);
  v_role text := public.league_cash_role(p_league);
  v_scope uuid[] := public.league_cash_scope(p_league);
  v_merge boolean;
  v_from date := COALESCE(p_from, DATE '2000-01-01');
  v_to date := COALESCE(p_to, public.cl_today());
  v_general boolean;
  v jsonb;
BEGIN
  IF v_from > v_to THEN
    RAISE EXCEPTION 'El período no es válido' USING ERRCODE = '22023';
  END IF;
  SELECT cash_merge_series INTO v_merge FROM leagues WHERE id = p_league;
  v_merge := COALESCE(v_merge, true);
  -- Vista de liga sin sumar series: solo lo general
  v_general := v_series IS NULL AND NOT v_merge;

  WITH champs AS (
    SELECT id, COALESCE(NULLIF(btrim(series_name), ''), name) AS label, display_order
    FROM championships WHERE league_id = p_league
  ),
  scope AS (
    SELECT * FROM champs WHERE (v_series IS NULL AND NOT v_general) OR id = v_series
  ),
  auto_all AS (
    SELECT tp.paid_on AS day, tp.amount, tp.championship_id
    FROM team_payments tp JOIN scope c ON c.id = tp.championship_id
    WHERE tp.status = 'approved' AND tp.paid_on <= v_to
  ),
  man_all AS (
    SELECT occurred_on AS day, kind, category, amount
    FROM league_cash_movements
    WHERE league_id = p_league AND status = 'active' AND occurred_on <= v_to
      AND CASE
            WHEN v_series IS NOT NULL THEN championship_id = v_series
            WHEN v_general THEN championship_id IS NULL
            ELSE true
          END
  ),
  auto_p AS (SELECT * FROM auto_all WHERE day >= v_from),
  man_p AS (SELECT * FROM man_all WHERE day >= v_from),
  months AS (
    SELECT to_char(day, 'YYYY-MM') AS m, sum(amount) FILTER (WHERE src = 'in') AS income, sum(amount) FILTER (WHERE src = 'out') AS expense
    FROM (
      SELECT day, amount, 'in' AS src FROM auto_p
      UNION ALL SELECT day, amount, kind FROM man_p
    ) x GROUP BY 1
  ),
  debts AS (
    SELECT t.championship_id, GREATEST(COALESCE(ch.charged, 0) - COALESCE(pa.paid, 0), 0) AS owed
    FROM teams t
    JOIN champs c ON c.id = t.championship_id
    LEFT JOIN LATERAL (SELECT sum(x.amount) AS charged FROM team_charges x WHERE x.team_id = t.id AND x.status = 'active') ch ON true
    LEFT JOIN LATERAL (SELECT sum(y.amount) AS paid FROM team_payments y WHERE y.team_id = t.id AND y.status = 'approved') pa ON true
  )
  SELECT jsonb_build_object(
    'role', v_role,
    'series_id', v_series,
    'merge', v_merge,
    'general_only', v_general,
    'from', p_from,
    'to', v_to,
    'income_auto', (SELECT COALESCE(sum(amount), 0) FROM auto_p),
    'income_manual', (SELECT COALESCE(sum(amount), 0) FROM man_p WHERE kind = 'in'),
    'expense', (SELECT COALESCE(sum(amount), 0) FROM man_p WHERE kind = 'out'),
    'balance', (SELECT COALESCE(sum(amount), 0) FROM auto_all)
             + (SELECT COALESCE(sum(CASE WHEN kind = 'in' THEN amount ELSE -amount END), 0) FROM man_all),
    'receivable', CASE WHEN v_general THEN NULL
                       ELSE (SELECT COALESCE(sum(owed), 0) FROM debts d WHERE v_series IS NULL OR d.championship_id = v_series) END,
    'months', COALESCE((SELECT jsonb_agg(jsonb_build_object('month', m, 'income', COALESCE(income, 0), 'expense', COALESCE(expense, 0)) ORDER BY m) FROM months), '[]'::jsonb),
    'categories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('kind', kind, 'category', category, 'total', total, 'count', n) ORDER BY kind, total DESC)
      FROM (SELECT kind, category, sum(amount) AS total, count(*) AS n FROM man_p GROUP BY kind, category) s
    ), '[]'::jsonb),
    'auto', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('month', m, 'championship_id', championship_id, 'series', label, 'total', total, 'count', n) ORDER BY m DESC, display_order, label)
      FROM (
        SELECT to_char(a.day, 'YYYY-MM') AS m, a.championship_id, c.label, c.display_order, sum(a.amount) AS total, count(*) AS n
        FROM auto_p a JOIN champs c ON c.id = a.championship_id
        GROUP BY 1, 2, 3, 4
      ) s
    ), '[]'::jsonb),
    -- Series que quien llama puede ver (para el selector)
    'series', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', id, 'label', label) ORDER BY display_order, label)
      FROM champs WHERE v_scope IS NULL OR id = ANY (v_scope)
    ), '[]'::jsonb),
    'can_collect', CASE WHEN v_series IS NOT NULL THEN public.can_collect_championship_payments(v_series) ELSE v_role = 'admin' END,
    'series_balances', CASE WHEN v_scope IS NULL AND v_series IS NULL THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'label', c.label,
        'balance',
          (SELECT COALESCE(sum(tp.amount), 0) FROM team_payments tp WHERE tp.championship_id = c.id AND tp.status = 'approved' AND tp.paid_on <= v_to)
          + (SELECT COALESCE(sum(CASE WHEN m.kind = 'in' THEN m.amount ELSE -m.amount END), 0)
             FROM league_cash_movements m WHERE m.league_id = p_league AND m.championship_id = c.id AND m.status = 'active' AND m.occurred_on <= v_to),
        'receivable', (SELECT COALESCE(sum(owed), 0) FROM debts d WHERE d.championship_id = c.id),
        'treasurers', COALESCE((
          SELECT jsonb_agg(COALESCE(p.full_name, 'Sin nombre') ORDER BY t.created_at)
          FROM league_treasurers t LEFT JOIN profiles p ON p.id = t.user_id
          WHERE t.league_id = p_league AND t.series IS NOT NULL AND c.id = ANY (t.series)
        ), '[]'::jsonb)
      ) ORDER BY c.display_order, c.label)
      FROM champs c
    ), '[]'::jsonb) ELSE NULL END,
    'general_balance', CASE WHEN v_scope IS NULL AND v_series IS NULL THEN (
      SELECT COALESCE(sum(CASE WHEN m.kind = 'in' THEN m.amount ELSE -m.amount END), 0)
      FROM league_cash_movements m WHERE m.league_id = p_league AND m.championship_id IS NULL AND m.status = 'active' AND m.occurred_on <= v_to
    ) ELSE NULL END,
    'treasurers', CASE WHEN v_role = 'admin' THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'user_id', t.user_id, 'name', COALESCE(p.full_name, 'Sin nombre'), 'can_collect', t.can_collect,
        'series', CASE WHEN t.series IS NULL THEN NULL ELSE COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label) ORDER BY c.display_order, c.label)
          FROM champs c WHERE c.id = ANY (t.series)
        ), '[]'::jsonb) END
      ) ORDER BY t.created_at)
      FROM league_treasurers t LEFT JOIN profiles p ON p.id = t.user_id WHERE t.league_id = p_league
    ), '[]'::jsonb) ELSE NULL END
  ) INTO v;
  RETURN v;
END;
$$;

DROP FUNCTION IF EXISTS public.league_cash_list(uuid, date, date, text, text, boolean, date, timestamptz, integer);

/*
  Movimientos manuales del período (más reciente primero, cursor por día y creación).
  Con la misma regla de filtro que league_cash_overview.
*/
CREATE OR REPLACE FUNCTION public.league_cash_list(
  p_league uuid, p_from date DEFAULT NULL, p_to date DEFAULT NULL,
  p_kind text DEFAULT NULL, p_category text DEFAULT NULL, p_include_void boolean DEFAULT false,
  p_before_day date DEFAULT NULL, p_before_created timestamptz DEFAULT NULL, p_limit integer DEFAULT 100,
  p_series uuid DEFAULT NULL
)
RETURNS TABLE (
  id uuid, kind text, category text, amount bigint, occurred_on date, championship_id uuid, series text,
  description text, method text, has_receipt boolean, status text, void_reason text,
  created_by_name text, created_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_series uuid := public.league_cash_series_for(p_league, p_series);
  v_general boolean;
BEGIN
  SELECT v_series IS NULL AND NOT COALESCE(l.cash_merge_series, true) INTO v_general FROM leagues l WHERE l.id = p_league;
  RETURN QUERY
  SELECT m.id, m.kind, m.category, m.amount, m.occurred_on, m.championship_id,
         COALESCE(NULLIF(btrim(c.series_name), ''), c.name),
         m.description, m.method, (m.receipt_path IS NOT NULL), m.status, m.void_reason,
         p.full_name, m.created_at
  FROM league_cash_movements m
  LEFT JOIN championships c ON c.id = m.championship_id
  LEFT JOIN profiles p ON p.id = m.created_by
  WHERE m.league_id = p_league
    AND CASE
          WHEN v_series IS NOT NULL THEN m.championship_id = v_series
          WHEN COALESCE(v_general, false) THEN m.championship_id IS NULL
          ELSE true
        END
    AND (p_include_void OR m.status = 'active')
    AND (p_from IS NULL OR m.occurred_on >= p_from)
    AND (p_to IS NULL OR m.occurred_on <= p_to)
    AND (p_kind IS NULL OR m.kind = p_kind)
    AND (p_category IS NULL OR m.category = p_category)
    AND (p_before_day IS NULL OR (m.occurred_on, m.created_at) < (p_before_day, COALESCE(p_before_created, 'infinity'::timestamptz)))
  ORDER BY m.occurred_on DESC, m.created_at DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 1000);
END;
$$;

-- ¿Quien llama puede ver/tocar un movimiento de esta serie (NULL = general de la liga)?
CREATE OR REPLACE FUNCTION public.league_cash_can_touch(p_league uuid, p_championship uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_scope uuid[] := public.league_cash_scope(p_league);
BEGIN
  IF public.league_cash_role(p_league) IS NULL THEN RETURN false; END IF;
  IF v_scope IS NULL THEN RETURN true; END IF;
  RETURN p_championship IS NOT NULL AND p_championship = ANY (v_scope);
END;
$$;

CREATE OR REPLACE FUNCTION public.league_cash_receipt(p_id uuid)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_league uuid; v_champ uuid; v_path text;
BEGIN
  SELECT league_id, championship_id, receipt_path INTO v_league, v_champ, v_path FROM league_cash_movements WHERE id = p_id;
  IF v_league IS NULL THEN RAISE EXCEPTION 'Movimiento no encontrado' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.league_cash_can_touch(v_league, v_champ) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  RETURN v_path;
END;
$$;

-- ============================== Escritura ==============================
CREATE OR REPLACE FUNCTION public.league_cash_add(
  p_league uuid, p_kind text, p_category text, p_amount bigint, p_occurred_on date,
  p_description text, p_method text, p_championship uuid DEFAULT NULL, p_receipt_path text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_id uuid;
BEGIN
  IF public.league_cash_role(p_league) IS NULL THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF p_championship IS NOT NULL AND NOT EXISTS (SELECT 1 FROM championships WHERE id = p_championship AND league_id = p_league) THEN
    RAISE EXCEPTION 'La serie no pertenece a esta liga' USING ERRCODE = '22023';
  END IF;
  IF NOT public.league_cash_can_touch(p_league, p_championship) THEN
    RAISE EXCEPTION 'Solo puedes registrar movimientos de tus series' USING ERRCODE = '42501';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 OR p_amount > 10000000000 THEN
    RAISE EXCEPTION 'Ingresa un monto válido' USING ERRCODE = '22023';
  END IF;
  IF p_occurred_on IS NULL OR p_occurred_on > public.cl_today() OR p_occurred_on < DATE '2000-01-01' THEN
    RAISE EXCEPTION 'La fecha no puede ser futura' USING ERRCODE = '22023';
  END IF;
  IF char_length(btrim(COALESCE(p_description, ''))) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'Escribe una descripción (máximo 200 caracteres)' USING ERRCODE = '22023';
  END IF;
  IF p_receipt_path IS NOT NULL AND p_receipt_path NOT LIKE p_league::text || '/%' THEN
    RAISE EXCEPTION 'Comprobante no válido' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM league_cash_movements WHERE created_by = auth.uid() AND created_at > now() - interval '1 day') >= 300 THEN
    RAISE EXCEPTION 'Llegaste al máximo de movimientos por día' USING ERRCODE = '22023';
  END IF;

  INSERT INTO league_cash_movements (league_id, kind, category, amount, occurred_on, championship_id, description, method, receipt_path, created_by)
  VALUES (p_league, p_kind, p_category, p_amount, p_occurred_on, p_championship, btrim(p_description), p_method, p_receipt_path, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION WHEN check_violation THEN
  RAISE EXCEPTION 'Revisa el tipo, la categoría y el medio de pago' USING ERRCODE = '22023';
END;
$$;

CREATE OR REPLACE FUNCTION public.league_cash_void(p_id uuid, p_reason text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_league uuid; v_champ uuid;
BEGIN
  SELECT league_id, championship_id INTO v_league, v_champ FROM league_cash_movements WHERE id = p_id AND status = 'active' FOR UPDATE;
  IF v_league IS NULL THEN RAISE EXCEPTION 'El movimiento no existe o ya está anulado' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.league_cash_can_touch(v_league, v_champ) THEN RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501'; END IF;
  IF char_length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Escribe el motivo de la anulación' USING ERRCODE = '22023';
  END IF;
  UPDATE league_cash_movements
  SET status = 'void', void_reason = btrim(p_reason), voided_by = auth.uid(), voided_at = now()
  WHERE id = p_id;
END;
$$;

-- Series válidas de la liga (sin repetir); NULL o vacío = toda la liga
CREATE OR REPLACE FUNCTION public.league_cash_clean_series(p_league uuid, p_series uuid[])
RETURNS uuid[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v uuid[];
BEGIN
  IF p_series IS NULL OR cardinality(p_series) = 0 THEN RETURN NULL; END IF;
  IF cardinality(p_series) > 30 THEN RAISE EXCEPTION 'Demasiadas series' USING ERRCODE = '22023'; END IF;
  SELECT array_agg(DISTINCT c.id) INTO v FROM championships c WHERE c.league_id = p_league AND c.id = ANY (p_series);
  IF v IS NULL OR cardinality(v) <> (SELECT count(DISTINCT x) FROM unnest(p_series) x) THEN
    RAISE EXCEPTION 'Alguna serie no pertenece a esta liga' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$$;

DROP FUNCTION IF EXISTS public.league_treasurer_add(uuid, text);

-- Nombra (o actualiza, si ya era) a un tesorero por correo. Máx. 15 por liga.
CREATE OR REPLACE FUNCTION public.league_treasurer_add(p_league uuid, p_email text, p_series uuid[] DEFAULT NULL, p_can_collect boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_user uuid; v_name text; v_series uuid[];
BEGIN
  PERFORM public.league_cash_require(p_league, true);
  v_series := public.league_cash_clean_series(p_league, p_series);
  SELECT u.id INTO v_user FROM auth.users u WHERE lower(u.email) = lower(btrim(COALESCE(p_email, ''))) LIMIT 1;
  IF v_user IS NULL OR NOT EXISTS (SELECT 1 FROM profiles WHERE id = v_user) THEN
    RAISE EXCEPTION 'No hay una cuenta de MedioGol con ese correo' USING ERRCODE = 'P0002';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('league_treasurers:' || p_league::text, 0));
  IF NOT EXISTS (SELECT 1 FROM league_treasurers WHERE league_id = p_league AND user_id = v_user)
     AND (SELECT count(*) FROM league_treasurers WHERE league_id = p_league) >= 15 THEN
    RAISE EXCEPTION 'La liga ya tiene 15 tesoreros' USING ERRCODE = '22023';
  END IF;
  INSERT INTO league_treasurers (league_id, user_id, added_by, series, can_collect)
  VALUES (p_league, v_user, auth.uid(), v_series, COALESCE(p_can_collect, false))
  ON CONFLICT (league_id, user_id) DO UPDATE SET series = EXCLUDED.series, can_collect = EXCLUDED.can_collect;
  SELECT full_name INTO v_name FROM profiles WHERE id = v_user;
  RETURN jsonb_build_object('user_id', v_user, 'name', COALESCE(v_name, 'Sin nombre'));
END;
$$;

CREATE OR REPLACE FUNCTION public.league_treasurer_update(p_league uuid, p_user uuid, p_series uuid[] DEFAULT NULL, p_can_collect boolean DEFAULT false)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public.league_cash_require(p_league, true);
  UPDATE league_treasurers
  SET series = public.league_cash_clean_series(p_league, p_series), can_collect = COALESCE(p_can_collect, false)
  WHERE league_id = p_league AND user_id = p_user;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa persona no es tesorera de la liga' USING ERRCODE = 'P0002'; END IF;
END;
$$;

-- Sumar o no las series a la caja de la liga (solo el administrador)
CREATE OR REPLACE FUNCTION public.league_cash_set_merge(p_league uuid, p_merge boolean)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  PERFORM public.league_cash_require(p_league, true);
  UPDATE leagues SET cash_merge_series = COALESCE(p_merge, true) WHERE id = p_league;
END;
$$;

-- ============================== Comprobantes ==============================
-- Ver: admin y tesorero de liga, todo; tesorero de serie, solo los de sus series o los que subió.
CREATE OR REPLACE FUNCTION public.can_read_league_receipt(p_name text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE v_league uuid; v_role text;
BEGIN
  IF (storage.foldername(p_name))[1] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false; END IF;
  v_league := ((storage.foldername(p_name))[1])::uuid;
  v_role := public.league_cash_role(v_league);
  IF v_role IS NULL THEN RETURN false; END IF;
  IF v_role <> 'series' THEN RETURN true; END IF;
  RETURN EXISTS (
      SELECT 1 FROM league_cash_movements m
      WHERE m.league_id = v_league AND m.receipt_path = p_name AND public.league_cash_can_touch(v_league, m.championship_id)
    )
    OR EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'league-receipts' AND o.name = p_name AND o.owner_id = (auth.uid())::text
    );
END;
$$;

DROP POLICY IF EXISTS "Caja de la liga ve comprobantes" ON storage.objects;
CREATE POLICY "Caja de la liga ve comprobantes" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'league-receipts' AND public.can_read_league_receipt(name));

-- ============================== Grants ==============================
REVOKE ALL ON FUNCTION public.league_cash_scope(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.league_cash_series_for(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.league_cash_can_touch(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.league_cash_clean_series(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.league_cash_role(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_collect_championship_payments(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.league_cash_overview(uuid, date, date, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.league_cash_list(uuid, date, date, text, text, boolean, date, timestamptz, integer, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.league_cash_receipt(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.league_cash_add(uuid, text, text, bigint, date, text, text, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.league_cash_void(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.league_treasurer_add(uuid, text, uuid[], boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.league_treasurer_update(uuid, uuid, uuid[], boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.league_cash_set_merge(uuid, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_read_league_receipt(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.league_cash_role(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_collect_championship_payments(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.league_cash_overview(uuid, date, date, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.league_cash_list(uuid, date, date, text, text, boolean, date, timestamptz, integer, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.league_cash_receipt(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.league_cash_add(uuid, text, text, bigint, date, text, text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.league_cash_void(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.league_treasurer_add(uuid, text, uuid[], boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.league_treasurer_update(uuid, uuid, uuid[], boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.league_cash_set_merge(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_league_receipt(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
