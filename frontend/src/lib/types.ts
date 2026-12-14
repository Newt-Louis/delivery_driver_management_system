export type Role = 'SUPERADMIN' | 'ADMIN_LOC' | 'ADMIN_OPE' | 'RECEIVING' | 'CHECKIN';
export type SlotStatus = 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'MAINTENANCE';
export type ReceivingUnit = string;
export type GoodsType = 'FRESH_FOOD' | 'AUTO_WAREHOUSE' | 'GENERAL_GOODS' | 'THI_CONG';
export type VehicleType = 'TRUCK' | 'MOTORBIKE';
export type DeliveryStatus =
  | 'REGISTERED'
  | 'WAITING'
  | 'CALLED'
  | 'RECEIVING'
  | 'AUTO_WAREHOUSE_RECEIVING'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'INCOMPLETED';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  unit: ReceivingUnit | null;
  operationUnits?: AuthPermissionUnit[];
  manageableUnits?: AuthPermissionUnit[];
  unitPermissions?: AuthPermissionUnit[];
  capabilities?: string[];
  department?: string | null;
  businessLocationId: string | null;
  isActive?: boolean;
  deletedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthPermissionUnit {
  id: string;
  unit?: ReceivingUnit;
  code: ReceivingUnit;
  displayName: string;
  shortName?: string;
  icon: string | null;
  businessLocationId: string;
  isActive: boolean;
}

export interface AuthUserProfile extends User {
  operationUnits: AuthPermissionUnit[];
  manageableUnits: AuthPermissionUnit[];
  capabilities: string[];
}

export interface BusinessLocation {
  id: string;
  code: string;
  locationName: string;
  address: string;
  avatarUrl: string | null;
  logoUrl: string | null;
  tagline: string | null;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
  unitConfigs?: Pick<UnitConfig, 'id' | 'unit' | 'displayName' | 'shortName' | 'icon' | 'isActive'>[];
}

export interface Zone {
  id: string;
  code: string;
  name: string;
  unitConfigId: string;
  unitConfig?: Pick<UnitConfig, 'id' | 'unit' | 'displayName' | 'shortName' | 'icon' | 'logoUrl' | 'primaryColor' | 'businessLocationId'>;
  slots?: Slot[];
  _count?: { slots: number };
}

export interface Slot {
  id: string;
  /** Internal code; no longer returned by /api/slots, slot_updated or dispatch (Việc 6). */
  code?: string;
  name: string;
  assignedUnit: ReceivingUnit;
  vehicleType: VehicleType;
  acceptedGoods: GoodsType[];
  goodsPriority: GoodsType[];
  autoAssign: boolean;
  maxCapacity: number;
  status: SlotStatus;
  isActive: boolean;
  /** Not returned by slot list APIs (unused). */
  currentDeliveryId?: string | null;
  lastUsedAt: string | null;
  zoneId: string;
  zone: {
    id: string;
    code: string;
    name: string;
    unitConfig?: Pick<UnitConfig, 'id' | 'unit' | 'displayName' | 'shortName' | 'icon' | 'logoUrl' | 'primaryColor' | 'businessLocationId'>;
  } | null;
  /** Slot list APIs return only a subset of delivery fields (see docs/api). */
  deliveries?: DeliveryRegistration[];
}

export interface DeliveryHistoryEvent {
  id: string;
  eventType: string;
  occurredAt: string;
  fromStatus: DeliveryStatus | null;
  toStatus: DeliveryStatus | null;
  message: string | null;
  reason: string | null;
  slotCode: string | null;
  slotName: string | null;
  actorLabel: string | null;
}

export interface DeliveryRegistration {
  id: string;
  registrationCode: string;
  vendorName: string;
  driverName: string;
  driverPhone: string;
  vehiclePlate: string;
  receivingUnit: ReceivingUnit;
  unitConfigId?: string | null;
  unitConfig?: Pick<UnitConfig, 'id' | 'unit' | 'displayName' | 'shortName' | 'icon' | 'logoUrl' | 'primaryColor' | 'businessLocationId'> | null;
  goodsType: GoodsType;
  poNumber: string | null;
  vendorCode: string | null;
  requestedTime: string | null;
  checkinTime: string | null;
  calledTime: string | null;
  receivingStartTime: string | null;
  completedTime: string | null;
  status: DeliveryStatus;
  assignedSlotId: string | null;
  assignedSlot: Slot | null;
  vehicleType: VehicleType;
  autoWarehouse: boolean;
  ticketNumber: number | null;
  note: string | null;
  cancelReason?: string | null;
  unitGoodsTypeId: string | null;
  unitGoodsType?: { id: string; name: string; emoji: string; baseType: GoodsType } | null;
  createdAt: string;
  updatedAt: string;
  callCount?: number;
  /** Dispatch only: a WAITING delivery has a same-vehicle-type slot with capacity at its location. */
  hasManualCallSlot?: boolean;
  isBorrowTurn?: boolean;
  /** Set when the delivery is called into a slot owned by another unit ("Mượn slot"). Dispatch only. */
  slotBorrow?: { lenderUnitConfigId: string; borrowerUnitConfigId: string } | null;
  /** Dispatch only: row listed in the LENDING unit's tab (`lentSlotRows`); actions are read-only there. */
  isLentSlotRow?: boolean;
  /** Dispatch only: requester has no permission on the delivery's unit; driver/vendor/PO/note are absent. */
  detailRestricted?: boolean;
}

/**
 * Delivery shape returned by the public `GET /api/deliveries/queue` and carried by the
 * `queue_updated` / `slot_updated` socket events. Personal fields (driver, vendor, PO, note)
 * and `registrationCode` are intentionally absent.
 */
export type PublicQueueDelivery = Pick<
  DeliveryRegistration,
  | 'id' | 'status' | 'ticketNumber' | 'vehiclePlate' | 'vehicleType' | 'goodsType'
  | 'receivingUnit' | 'unitConfigId' | 'unitConfig' | 'assignedSlotId'
  | 'checkinTime' | 'calledTime' | 'receivingStartTime' | 'createdAt' | 'callCount'
> & {
  assignedSlot: Pick<Slot, 'id' | 'name' | 'vehicleType' | 'zone'> | null;
};

export interface UnitBranding {
  displayName: string;
  shortName: string;
  description: string;
  icon: string | null;
  logoUrl: string | null;
  primaryColor: string;
}

export interface ReceivingTimeConfig {
  id: string;
  unit: ReceivingUnit;
  unitConfigId?: string | null;
  unitConfig?: Pick<UnitConfig, 'id' | 'unit' | 'displayName' | 'shortName' | 'icon' | 'logoUrl' | 'primaryColor' | 'businessLocationId'> | null;
  vehicleType: VehicleType;
  goodsType: GoodsType;
  configuredMinutes: number;
  recommendedMinutes: number | null;
  sampleCount: number;
  lastAnalyzedAt: string | null;
  updatedAt: string;
  // enriched by API
  liveAvgMinutes: number | null;
  liveSampleCount: number;
  diffMinutes: number | null;
  confidence: 'high' | 'medium' | 'low';
  shouldUpdate: boolean;
}

export interface MallBranding {
  id?: string;
  code?: string;
  locationName?: string;
  mallName: string;
  address?: string;
  avatarUrl?: string | null;
  logoUrl: string | null;
  tagline: string | null;
}

export interface UnitConfig {
  id: string;
  unit: ReceivingUnit;
  businessLocationId: string;
  isActive?: boolean;
  freshFoodEnabled: boolean;
  generalGoodsEnabled: boolean;
  thiCongEnabled: boolean;
  sundayFreshFoodOnly: boolean;
  truckSlotMinutes: number;
  motorbikeSlotMinutes: number;
  autoCancelCalledEnabled: boolean;
  autoCancelCalledAfterMinutes: number;
  vendorApiUrl: string | null;
  poApiUrl: string | null;
  displayName: string;
  shortName: string;
  description: string;
  icon: string | null;
  logoUrl: string | null;
  primaryColor: string;
}

export interface UnitGoodsType {
  id: string;
  unit: ReceivingUnit;
  name: string;
  emoji: string;
  baseType: GoodsType;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryTimeWindow {
  id: string;
  unit: ReceivingUnit;
  goodsType: GoodsType;
  unitGoodsTypeId: string | null;
  label: string | null;
  startTime: string;
  endTime: string;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardSummary {
  waiting: number;
  freshFoodWaiting: number;
  receiving: number;
  slotsOccupied: number;
  slotsAvailable: number;
  // backward-compat aliases (kept until all displays updated)
  docksOccupied: number;
  docksAvailable: number;
  totalToday: number;
  completedToday: number;
  cancelledToday: number;
  noShowRisk: number;
  urgentFreshFood: number;
  registeredToday: number;
  expiredToday: number;
  totalRegisteredToday: number;
  totalCheckedInToday: number;
}

export interface UnitStats {
  registered: number;
  waiting: number;
  called: number;
  receiving: number;
  trucksWaiting: number;
  motorbikesWaiting: number;
  slotsTotal: number;
  slotsAvailable: number;
  truckSlotsAvailable: number;
  mbSlotsAvailable: number;
  // backward-compat aliases
  docksTotal: number;
  docksAvailable: number;
  truckDocksAvailable: number;
  mbDocksAvailable: number;
  avgWaitMinutes: number | null;
}

export interface UnitInsight {
  alerts: { level: 'critical' | 'warning'; message: string; deliveryId?: string }[];
  recommendations: { kind?: string; message: string; deliveryId?: string; slotId?: string }[];
  stats: UnitStats;
  nextHour: { count: number; firstSlot: string | null };
}

export interface UnitDispatch {
  goodsTypes?: Pick<UnitGoodsType, 'id' | 'name'>[];
  unitConfig?: Pick<UnitConfig, 'id' | 'unit' | 'displayName' | 'shortName' | 'icon' | 'logoUrl' | 'primaryColor' | 'businessLocationId'>;
  active: DeliveryRegistration[];
  /** Other units' deliveries occupying this unit's slots ("Mượn slot"), shown read-only. */
  lentSlotRows?: DeliveryRegistration[];
  upcoming: DeliveryRegistration[];
  insights: UnitInsight;
}

export type DispatchData = Record<string, UnitDispatch>;

export interface AutoWarehouseVendor {
  id: string;
  unit: ReceivingUnit;
  unitConfigId?: string | null;
  unitConfig?: Pick<UnitConfig, 'id' | 'unit' | 'displayName' | 'shortName' | 'icon' | 'logoUrl' | 'primaryColor' | 'businessLocationId'> | null;
  vendorCode: string;
  vendorName: string;
  active: boolean;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}
