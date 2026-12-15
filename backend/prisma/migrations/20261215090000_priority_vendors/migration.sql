BEGIN;

ALTER TYPE "GoodsType" RENAME VALUE 'AUTO_WAREHOUSE' TO 'PRIORITY_VENDOR';

-- Old Backoffice encoded "all four selected" as an empty accepted list and an explicit priority list.
UPDATE slots SET accepted_goods = enum_range(NULL::"GoodsType")
WHERE cardinality(accepted_goods) = 0 AND 'PRIORITY_VENDOR' = ANY(goods_priority);

ALTER TABLE auto_warehouse_vendors RENAME TO priority_vendors;
ALTER TABLE priority_vendors RENAME CONSTRAINT auto_warehouse_vendors_pkey TO priority_vendors_pkey;
ALTER TABLE priority_vendors RENAME CONSTRAINT auto_warehouse_vendors_unit_config_id_fkey TO priority_vendors_unit_config_id_fkey;
ALTER INDEX auto_warehouse_vendors_unit_config_id_active_idx RENAME TO priority_vendors_unit_config_id_active_idx;
ALTER INDEX auto_warehouse_vendors_unit_config_id_vendor_code_key RENAME TO priority_vendors_unit_config_id_vendor_code_key;

ALTER TABLE delivery_registrations RENAME COLUMN auto_warehouse TO priority_vendor;
ALTER TABLE delivery_history RENAME COLUMN auto_warehouse TO priority_vendor;
ALTER TABLE registration_history RENAME COLUMN auto_warehouse TO priority_vendor;
-- New positive matches require a signed vendor code. Previously classified trips
-- can still have that classification confirmed or revoked at check-in.
ALTER TABLE delivery_registrations ADD COLUMN vendor_code_verified boolean NOT NULL DEFAULT false;

UPDATE delivery_history_events
SET metadata = coalesce(metadata, '{}'::jsonb) || '{"legacyWarehouseReceiving":true}'::jsonb
WHERE event_type = 'AUTO_WAREHOUSE_RECEIVING_STARTED'
   OR from_status = 'AUTO_WAREHOUSE_RECEIVING' OR to_status = 'AUTO_WAREHOUSE_RECEIVING';

UPDATE delivery_registrations SET status = 'RECEIVING' WHERE status = 'AUTO_WAREHOUSE_RECEIVING';
UPDATE delivery_history_events SET from_status = 'RECEIVING' WHERE from_status = 'AUTO_WAREHOUSE_RECEIVING';
UPDATE delivery_history_events SET to_status = 'RECEIVING' WHERE to_status = 'AUTO_WAREHOUSE_RECEIVING';
UPDATE delivery_history_events SET event_type = 'RECEIVING_STARTED' WHERE event_type = 'AUTO_WAREHOUSE_RECEIVING_STARTED';

ALTER TYPE "DeliveryStatus" RENAME TO "DeliveryStatus_old";
CREATE TYPE "DeliveryStatus" AS ENUM ('REGISTERED','WAITING','CALLED','RECEIVING','COMPLETED','CANCELLED','EXPIRED','INCOMPLETED');
ALTER TABLE delivery_registrations ALTER COLUMN status DROP DEFAULT,
  ALTER COLUMN status TYPE "DeliveryStatus" USING status::text::"DeliveryStatus",
  ALTER COLUMN status SET DEFAULT 'REGISTERED';
ALTER TABLE delivery_history_events
  ALTER COLUMN from_status TYPE "DeliveryStatus" USING from_status::text::"DeliveryStatus",
  ALTER COLUMN to_status TYPE "DeliveryStatus" USING to_status::text::"DeliveryStatus";
DROP TYPE "DeliveryStatus_old";

ALTER TYPE "DeliveryHistoryEventType" RENAME TO "DeliveryHistoryEventType_old";
CREATE TYPE "DeliveryHistoryEventType" AS ENUM ('REGISTERED','CHECKED_IN','AUTO_ASSIGNED','MANUAL_CALLED','RECALLED','REASSIGNED_SLOT','RECEIVING_STARTED','COMPLETED','CANCELLED','EXPIRED_NO_SHOW','EXPIRED_WAITING','INCOMPLETED','ARCHIVED');
ALTER TABLE delivery_history_events ALTER COLUMN event_type TYPE "DeliveryHistoryEventType"
  USING event_type::text::"DeliveryHistoryEventType";
DROP TYPE "DeliveryHistoryEventType_old";

UPDATE audit_logs SET target_type = 'PriorityVendor' WHERE target_type = 'AutoWarehouseVendor';
UPDATE audit_logs SET action = replace(action, 'auto_warehouse_vendor.', 'priority_vendor.')
WHERE action IN ('auto_warehouse_vendor.create','auto_warehouse_vendor.update','auto_warehouse_vendor.deactivate');

-- Translate exact JSON keys/values, leaving messages, notes and other free text intact.
CREATE FUNCTION pg_temp.priority_snapshot(v jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE result jsonb;
BEGIN
  CASE jsonb_typeof(v)
    WHEN 'object' THEN
      SELECT coalesce(jsonb_object_agg(CASE key WHEN 'autoWarehouse' THEN 'priorityVendor'
        WHEN 'AUTO_WAREHOUSE' THEN 'PRIORITY_VENDOR' ELSE key END, pg_temp.priority_snapshot(value)), '{}')
        INTO result FROM jsonb_each(v);
    WHEN 'array' THEN
      SELECT coalesce(jsonb_agg(pg_temp.priority_snapshot(value) ORDER BY ord), '[]')
        INTO result FROM jsonb_array_elements(v) WITH ORDINALITY AS items(value,ord);
    ELSE result := CASE v WHEN '"AUTO_WAREHOUSE"' THEN '"PRIORITY_VENDOR"'::jsonb
      WHEN '"AUTO_WAREHOUSE_RECEIVING"' THEN '"RECEIVING"'::jsonb
      WHEN '"AUTO_WAREHOUSE_RECEIVING_STARTED"' THEN '"RECEIVING_STARTED"'::jsonb ELSE v END;
  END CASE;
  RETURN result;
END $$;
DO $$
DECLARE col record;
BEGIN
  FOR col IN SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = current_schema() AND data_type = 'jsonb'
      AND table_name IN ('delivery_history','delivery_history_events','registration_history','scheduler_job_histories','audit_logs')
  LOOP
    EXECUTE format('UPDATE %I SET %I = pg_temp.priority_snapshot(%I) WHERE %I::text ~ %L',
      col.table_name,col.column_name,col.column_name,col.column_name,'"(autoWarehouse|AUTO_WAREHOUSE(_RECEIVING(_STARTED)?)?)"');
  END LOOP;
END $$;

ALTER TABLE unit_goods_types DROP COLUMN emoji;
UPDATE unit_goods_types SET name = 'NCC Ưu tiên' WHERE base_type = 'PRIORITY_VENDOR'
  AND lower(name) = 'kho tự động';

-- Use the same transaction for every creation path (Backoffice, API, seed and SQL).
CREATE FUNCTION ensure_standard_unit_goods(config_id text, unit_code text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO unit_goods_types (id,unit,unit_config_id,name,base_type,sort_order,updated_at)
  SELECT gen_random_uuid()::text,unit_code,config_id,standard.name,standard.base_type::"GoodsType",standard.position,now()
  FROM (VALUES ('FRESH_FOOD','Hàng bảo quản nhiệt độ',1),('GENERAL_GOODS','Hàng thường',2),
               ('THI_CONG','Hàng thi công',3),('PRIORITY_VENDOR','NCC Ưu tiên',4)) AS standard(base_type,name,position)
  WHERE NOT EXISTS (SELECT FROM unit_goods_types g WHERE g.unit_config_id=config_id AND g.base_type=standard.base_type::"GoodsType");
$$;
SELECT ensure_standard_unit_goods(id,unit) FROM unit_configs;
CREATE FUNCTION seed_new_unit_goods() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM ensure_standard_unit_goods(NEW.id,NEW.unit);
  RETURN NEW;
END $$;
CREATE TRIGGER seed_unit_goods AFTER INSERT ON unit_configs FOR EACH ROW EXECUTE FUNCTION seed_new_unit_goods();

-- Repair the type reference of operational deliveries and their snapshots.
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['delivery_registrations','delivery_history','registration_history']
  LOOP
    EXECUTE format('UPDATE %I d SET unit_goods_type_id = g.id FROM
      (SELECT DISTINCT ON (unit_config_id,base_type) id,unit_config_id,base_type FROM unit_goods_types
       ORDER BY unit_config_id,base_type,sort_order,id) g
      WHERE d.unit_config_id=g.unit_config_id AND d.goods_type=g.base_type
        AND NOT EXISTS (SELECT FROM unit_goods_types existing WHERE existing.id=d.unit_goods_type_id
          AND existing.unit_config_id=d.unit_config_id AND existing.base_type=d.goods_type)',tbl);
  END LOOP;
END $$;
COMMIT;
