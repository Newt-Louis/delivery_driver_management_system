import { useEffect, useMemo, useState } from 'react';
import { Collapse, Empty, Descriptions, Grid, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { DeliveryRegistration, UnitDispatch } from '../../../lib/types';
import { GOODS_CSV_LABEL, VEHICLE_LABEL } from '../constants';
import type { UnitKey, VehicleTypeFilter } from '../types';
import { getDeliveryUnitConfig, getUnitMeta, matchesDeliveryFilter } from '../utils';
import UnitBrandMark from './UnitBrandMark';
import { ScrollableRows } from './ScrollableRows';
import FilterBar, { type GoodsFilterOptions } from './FilterBar';
import { useProgressiveRows } from '../hooks/useProgressiveRows';

const businessDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const displayDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
export default function UpcomingSection({ deliveries, goodsOptions, unit, unitConfig, unitConfigsByUnit }: { deliveries: DeliveryRegistration[]; goodsOptions: GoodsFilterOptions; unit?: UnitKey; unitConfig?: UnitDispatch['unitConfig']; unitConfigsByUnit?: Record<string, UnitDispatch['unitConfig'] | undefined> }) {
 const [goodsId, setGoodsId] = useState<string>();
 const today = businessDate.format(new Date());
 const screens = Grid.useBreakpoint();
 const [search, setSearch] = useState('');
 const [vehicleFilter, setVehicleFilter] = useState<VehicleTypeFilter>('ALL');
 const filtered = useMemo(() => {
   const query = search.trim().toLowerCase();
   return deliveries.filter(delivery => matchesDeliveryFilter(delivery, query, vehicleFilter)
     && (!goodsId || delivery.unitGoodsTypeId === goodsId));
 }, [deliveries, search, vehicleFilter, goodsId]);
 const { scrollRef, limit, hasMore, loadMore, reset } = useProgressiveRows(filtered.length);
 useEffect(() => { reset(); }, [unit, reset]);
 const visible = filtered.slice(0, limit);
 if (!deliveries.length) return null;
 function date(d: DeliveryRegistration) {
   const scheduled = new Date(d.requestedTime ?? d.createdAt);
   return <>{displayDate.format(scheduled)} {businessDate.format(scheduled) < today && <Tag color="warning">Quá ngày</Tag>}</>;
 }
 function unitName(d: DeliveryRegistration) { return getUnitMeta(d.receivingUnit, getDeliveryUnitConfig(d, unitConfigsByUnit?.[d.receivingUnit] ?? unitConfig)); }
 const columns: ColumnsType<DeliveryRegistration> = [
  { title: 'Ngày giao', key: 'date', render: (_, d) => date(d) },
  { title: 'Biển số', dataIndex: 'vehiclePlate' },
  ...(!unit ? [{ title: 'Đơn vị', key: 'unit', render: (_: unknown, d: DeliveryRegistration) => { const meta = unitName(d); return <Space><UnitBrandMark meta={meta} />{meta.label}</Space>; } }] : []),
  { title: 'Nhà cung cấp', dataIndex: 'vendorName' }, { title: 'Loại xe', key: 'vehicle', render: (_, d) => VEHICLE_LABEL[d.vehicleType] }, { title: 'Hàng', key: 'goods', render: (_, d) => <Typography.Text strong>{GOODS_CSV_LABEL[d.goodsType] ?? d.goodsType}</Typography.Text> }, { title: 'Mã ĐK', dataIndex: 'registrationCode' },
 ];
 const content = screens.lg ? <Table rowKey="id" columns={columns} dataSource={visible} pagination={false} scroll={{ x: 900 }} /> : <Collapse items={visible.map(d => ({ key: d.id, label: <Space orientation="vertical" size={0}><Typography.Text strong>{d.vehiclePlate}</Typography.Text><Typography.Text type="secondary">{unitName(d).label}</Typography.Text></Space>, children: <Descriptions size="small" column={1} items={[{ key: 'date', label: 'Ngày giao', children: date(d) }, ...(!unit ? [{ key: 'unit', label: 'Đơn vị', children: unitName(d).label }] : []), { key: 'vendor', label: 'Nhà cung cấp', children: d.vendorName }, { key: 'vehicle', label: 'Loại xe', children: VEHICLE_LABEL[d.vehicleType] }, { key: 'goods', label: 'Hàng', children: <Typography.Text strong>{GOODS_CSV_LABEL[d.goodsType] ?? d.goodsType}</Typography.Text> }, { key: 'registration', label: 'Mã ĐK', children: d.registrationCode }]} /> }))} />;
 return <Collapse className="mt-5" defaultActiveKey={['upcoming']} items={[{ key: 'upcoming', label: `Đã đặt — chưa check-in (${deliveries.length})`, children: <>
   <FilterBar goodsOptions={goodsOptions} goodsId={goodsId} onGoods={id => { setGoodsId(id); reset(); }} search={search} onSearch={value => { setSearch(value); reset(); }} vehicleFilter={vehicleFilter}
     onVehicle={value => { setVehicleFilter(value); reset(); }} total={filtered.length} />
   <ScrollableRows label="Xe đã đặt — chưa check-in" scrollRef={scrollRef} hasMore={hasMore} onLoadMore={loadMore}>
     {filtered.length ? content : <Empty description="Không tìm thấy kết quả phù hợp" />}
   </ScrollableRows>
 </> }]} />;
}
