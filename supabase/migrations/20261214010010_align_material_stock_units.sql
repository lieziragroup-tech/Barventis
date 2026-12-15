CREATE OR REPLACE FUNCTION public.material_unit_key_v18(p_unit text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE key
    WHEN 'g' THEN 'gr' WHEN 'gram' THEN 'gr' WHEN 'grams' THEN 'gr' WHEN 'grm' THEN 'gr'
    WHEN 'kilogram' THEN 'kg' WHEN 'kilograms' THEN 'kg'
    WHEN 'milligram' THEN 'mg' WHEN 'milligrams' THEN 'mg'
    WHEN 'liter' THEN 'l' WHEN 'litre' THEN 'l' WHEN 'liters' THEN 'l' WHEN 'litres' THEN 'l' WHEN 'ltr' THEN 'l'
    WHEN 'milliliter' THEN 'ml' WHEN 'milliliters' THEN 'ml' WHEN 'millilitre' THEN 'ml' WHEN 'millilitres' THEN 'ml'
    WHEN 'pc' THEN 'pcs' WHEN 'piece' THEN 'pcs' WHEN 'pieces' THEN 'pcs' WHEN 'unit' THEN 'pcs' WHEN 'units' THEN 'pcs'
    WHEN 'pack' THEN 'pck' WHEN 'pak' THEN 'pck' WHEN 'botol' THEN 'btl' WHEN 'bottle' THEN 'btl'
    WHEN 'karton' THEN 'carton' WHEN 'crtn' THEN 'carton' WHEN 'ctn' THEN 'carton' WHEN 'dus' THEN 'carton' WHEN 'box' THEN 'carton'
    WHEN 'drigen' THEN 'jerigen' WHEN 'kaleng' THEN 'can' ELSE key END
  FROM (SELECT regexp_replace(lower(btrim(split_part(coalesce(p_unit,''), '/', 1))), '\.$', '') AS key) AS input;
$$;

CREATE OR REPLACE FUNCTION public.material_unit_ratio_v18(p_from text, p_to text)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_from = p_to AND p_from <> '' THEN 1
    WHEN p_from IN ('mg','gr','kg') AND p_to IN ('mg','gr','kg') THEN
      (CASE p_from WHEN 'mg' THEN 0.001 WHEN 'kg' THEN 1000 ELSE 1 END)::numeric /
      (CASE p_to WHEN 'mg' THEN 0.001 WHEN 'kg' THEN 1000 ELSE 1 END)
    WHEN p_from IN ('ml','l') AND p_to IN ('ml','l') THEN
      (CASE p_from WHEN 'l' THEN 1000 ELSE 1 END)::numeric /
      (CASE p_to WHEN 'l' THEN 1000 ELSE 1 END)
  END;
$$;

CREATE OR REPLACE FUNCTION public.material_pack_definition_v18(p_stock text, p_full_pack text)
RETURNS TABLE(pack_unit text, content_unit text, content_qty numeric, compatible boolean)
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  WITH parts AS (
    SELECT btrim(split_part(coalesce(p_full_pack,''), '/', 1)) AS spec
  ), parsed AS (
    SELECT strpos(spec, '=') > 0 AS structured,
      CASE WHEN strpos(spec, '=') > 0 THEN public.material_unit_key_v18(split_part(spec,'=',1)) ELSE p_stock END AS pack,
      regexp_match(
        btrim(CASE WHEN strpos(spec,'=') > 0 THEN substring(spec FROM strpos(spec,'=')+1) ELSE spec END),
        '^([0-9]+(?:\.[0-9]+)?|\.[0-9]+)\s*([A-Za-z]+\.?)[[:space:]]*$'
      ) AS pack_parts
    FROM parts
  ), definition AS (
    SELECT structured, pack, public.material_unit_key_v18(pack_parts[2]) AS content, pack_parts[1]::numeric AS qty
    FROM parsed
  )
  SELECT pack, content, qty, (
    public.material_unit_ratio_v18(content, p_stock) IS NOT NULL
    OR (pack = p_stock AND p_stock IN ('pck','btl','carton','case','can','galon','jerigen','sachet','jar','cup','bag','krat'))
    OR (structured AND pack = p_stock AND p_stock = 'pcs' AND content IN ('gr','kg','mg','ml','l'))
  ) FROM definition WHERE qty > 0 AND content <> '';
$$;

CREATE OR REPLACE FUNCTION public.convert_material_qty_to_stock_unit_v3(
  p_tenant_id uuid,
  p_material_id bigint,
  p_qty numeric,
  p_from_unit text
) RETURNS numeric LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_stock text;
  v_branch uuid;
  v_full_pack text;
  v_from text := public.material_unit_key_v18(p_from_unit);
  v_ratio numeric;
  v_min numeric;
  v_max numeric;
  v_qty numeric;
BEGIN
  IF p_qty IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric) OR p_qty < 0 THEN
    RAISE EXCEPTION 'Kuantitas konversi harus berupa angka tidak negatif.';
  END IF;
  IF coalesce(p_qty, 0) = 0 THEN RETURN 0; END IF;

  SELECT public.material_unit_key_v18(unit), full_pack, branch_id INTO v_stock,v_full_pack,v_branch
  FROM public.materials WHERE id=p_material_id AND tenant_id=p_tenant_id;
  IF NOT FOUND OR v_stock = '' THEN RAISE EXCEPTION 'Satuan stok untuk material % tidak tersedia.', p_material_id; END IF;
  IF v_from = '' THEN v_from := v_stock; END IF;

  v_ratio := public.material_unit_ratio_v18(v_from, v_stock);
  IF v_ratio IS NULL THEN
    WITH pairs AS (
      SELECT d.pack_unit AS first_unit, d.content_unit AS second_unit, d.content_qty AS factor
      FROM public.material_pack_definition_v18(v_stock,v_full_pack) d
      WHERE d.compatible
      UNION ALL
      SELECT public.material_unit_key_v18(c.to_unit), public.material_unit_key_v18(c.from_unit), c.factor
      FROM public.unit_conversions c
      WHERE c.material_id=p_material_id AND c.tenant_id=p_tenant_id
        AND (c.branch_id IS NULL OR c.branch_id=v_branch)
        AND c.factor > 0 AND c.factor NOT IN ('NaN'::numeric,'Infinity'::numeric)
    ), ratios AS (
      SELECT coalesce(public.material_unit_ratio_v18(v_from, first_unit) * factor * public.material_unit_ratio_v18(second_unit, v_stock),
        public.material_unit_ratio_v18(v_from, second_unit) / factor * public.material_unit_ratio_v18(first_unit, v_stock)) AS ratio
      FROM pairs
    )
    SELECT min(ratio),max(ratio) INTO v_min,v_max FROM ratios;
    IF v_min IS NULL THEN
      RAISE EXCEPTION 'Konversi satuan % ke % untuk bahan % tidak tersedia.', v_from,v_stock,p_material_id;
    END IF;
    IF v_max-v_min > v_max*0.00000001 THEN
      RAISE EXCEPTION 'Data konversi satuan % ke % untuk bahan % tidak konsisten.', v_from,v_stock,p_material_id;
    END IF;
    v_ratio := v_min;
  END IF;

  v_qty := p_qty*v_ratio;
  IF v_qty > 0 AND round(v_qty,4) = 0 THEN
    RAISE EXCEPTION 'Kuantitas bahan % terlalu kecil untuk disimpan dalam empat desimal satuan %.', p_material_id,v_stock;
  END IF;
  RETURN round(v_qty,4);
END;
$$;

CREATE OR REPLACE FUNCTION public.stock_units_per_pack_v3(p_tenant_id uuid,p_material_id bigint)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_stock text;
  v_full_pack text;
  v_pack record;
  v_branch uuid;
  v_stock_ratio numeric;
BEGIN
  SELECT public.material_unit_key_v18(unit),full_pack,branch_id INTO v_stock,v_full_pack,v_branch
  FROM public.materials WHERE id=p_material_id AND tenant_id=p_tenant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Material % tidak ditemukan untuk konversi kemasan.', p_material_id; END IF;
  SELECT * INTO v_pack FROM public.material_pack_definition_v18(v_stock,v_full_pack);
  IF NOT FOUND THEN RETURN 1; END IF;
  v_stock_ratio := public.material_unit_ratio_v18(v_pack.content_unit,v_stock);
  IF v_stock_ratio IS NOT NULL THEN RETURN v_pack.content_qty*v_stock_ratio; END IF;
  IF v_pack.compatible AND v_pack.pack_unit=v_stock THEN RETURN 1; END IF;
  IF EXISTS (
    SELECT 1 FROM public.unit_conversions c
    WHERE c.material_id=p_material_id AND c.tenant_id=p_tenant_id
      AND (c.branch_id IS NULL OR c.branch_id=v_branch)
      AND c.factor > 0 AND c.factor NOT IN ('NaN'::numeric,'Infinity'::numeric)
      AND (
        (public.material_unit_ratio_v18(v_pack.content_unit,public.material_unit_key_v18(c.to_unit)) IS NOT NULL
          AND public.material_unit_ratio_v18(public.material_unit_key_v18(c.from_unit),v_stock) IS NOT NULL)
        OR
        (public.material_unit_ratio_v18(v_pack.content_unit,public.material_unit_key_v18(c.from_unit)) IS NOT NULL
          AND public.material_unit_ratio_v18(public.material_unit_key_v18(c.to_unit),v_stock) IS NOT NULL)
      )
  ) THEN
    RETURN public.convert_material_qty_to_stock_unit_v3(p_tenant_id,p_material_id,v_pack.content_qty,v_pack.content_unit);
  END IF;
  RETURN 1;
END;
$$;

REVOKE ALL ON FUNCTION public.material_unit_key_v18(text), public.material_unit_ratio_v18(text,text),
  public.material_pack_definition_v18(text,text), public.convert_material_qty_to_stock_unit_v3(uuid,bigint,numeric,text),
  public.stock_units_per_pack_v3(uuid,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.material_unit_key_v18(text), public.material_unit_ratio_v18(text,text),
  public.material_pack_definition_v18(text,text), public.convert_material_qty_to_stock_unit_v3(uuid,bigint,numeric,text),
  public.stock_units_per_pack_v3(uuid,bigint) TO authenticated, service_role;
