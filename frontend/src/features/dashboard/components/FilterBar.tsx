import { Button, Input, Select, Space, Typography } from 'antd';
import { STATUS_FILTER_OPTIONS, VEHICLE_FILTER_OPTIONS } from '../constants';
import type { StatusFilter, VehicleTypeFilter } from '../types';

export type GoodsFilterOptions = { value: string; label: string }[];

interface Props {
  goodsOptions: GoodsFilterOptions;
  goodsId?: string;
  onGoods: (id?: string) => void;
  search: string;
  onSearch: (value: string) => void;
  statusFilter?: StatusFilter;
  onStatus?: (value: StatusFilter) => void;
  vehicleFilter: VehicleTypeFilter;
  onVehicle: (value: VehicleTypeFilter) => void;
  total: number;
  onExport?: () => void;
}

export default function FilterBar({ goodsOptions, goodsId, onGoods, search, onSearch, statusFilter = 'ALL', onStatus, vehicleFilter, onVehicle, total, onExport }: Props) {
  return (
    <Space wrap className="mb-3 w-full">
      <Input
        allowClear
        aria-label={onStatus ? 'Tìm kiếm xe đang điều phối' : 'Tìm kiếm xe đã đặt'}
        placeholder={onStatus ? 'Tìm biển số, số thẻ, nhà CC...' : 'Tìm biển số, mã ĐK, nhà CC...'}
        value={search}
        onChange={event => onSearch(event.target.value)}
        style={{ width: 240, maxWidth: '100%' }}
      />
      {onStatus && <Select
        aria-label="Trạng thái"
        value={statusFilter}
        onChange={onStatus}
        options={STATUS_FILTER_OPTIONS.map(o => ({ value: o.k, label: o.label }))}
        style={{ minWidth: 140 }}
      />}
      <Select
        aria-label="Loại xe"
        value={vehicleFilter}
        onChange={onVehicle}
        options={VEHICLE_FILTER_OPTIONS.map(o => ({ value: o.k, label: o.label }))}
        style={{ minWidth: 140 }}
      />
      <Select
        aria-label="Loại hàng"
        placeholder="Tất cả loại hàng"
        value={goodsId}
        allowClear
        onChange={onGoods}
        options={goodsOptions}
        popupMatchSelectWidth={false}
        style={{ width: 200 }}
      />
      {(search || goodsId || statusFilter !== 'ALL' || vehicleFilter !== 'ALL') && <Typography.Text type="secondary">{total} kết quả</Typography.Text>}
      {onExport && <Button color="green" variant="solid" onClick={onExport}>Xuất Excel</Button>}
    </Space>
  );
}
