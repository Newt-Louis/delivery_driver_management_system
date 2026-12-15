ALTER TABLE "unit_configs"
    ADD COLUMN "priority_vendor_enabled" BOOLEAN NOT NULL DEFAULT true,
    DROP COLUMN "truck_max_per_slot",
    DROP COLUMN "motorbike_max_per_slot",
    DROP COLUMN "vendor_api_url",
    DROP COLUMN "vendor_api_key",
    DROP COLUMN "po_api_url",
    DROP COLUMN "po_api_key";
