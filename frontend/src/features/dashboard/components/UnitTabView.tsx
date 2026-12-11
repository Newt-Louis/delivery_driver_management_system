import type { DeliveryRegistration, UnitDispatch } from '../../../lib/types';
import type { DeliveryLifecycleAction, UnitKey } from '../types';
import { Empty, Typography } from 'antd';
import AICard from './AICard';
import QueueTable from './QueueTable';
import UnitHeader from './UnitHeader';
import UpcomingSection from './UpcomingSection';

interface UnitTabViewProps {
  receivingOnly: boolean;
  unit: UnitKey;
  unitDispatch?: UnitDispatch;
  actionLoading: string | null;
  onSuggestionAction: (id: string, slotId?: string) => void;
  onCall: (delivery: DeliveryRegistration, slotId?: string) => void;
  onAction: (id: string, action: DeliveryLifecycleAction) => void;
  onRecall: (delivery: DeliveryRegistration) => void;
}

export default function UnitTabView({
  receivingOnly,
  unit,
  unitDispatch,
  actionLoading,
  onSuggestionAction,
  onCall,
  onAction,
  onRecall,
}: UnitTabViewProps) {
  if (!unitDispatch) {
    return <Empty description="Không có dữ liệu" />;
  }

  return (
    <div>
      {!receivingOnly && (
        <>
          <UnitHeader unit={unit} unitDispatch={unitDispatch} />
          {/* Tạm ẩn gợi ý điều phối, chờ quyết định sử dụng lại hoặc bỏ.
          <AICard unitDispatch={unitDispatch} onAction={onSuggestionAction} />
          */}
        </>
      )}
      <Typography.Title level={4}>Đang điều phối ({unitDispatch.active.length})</Typography.Title>
      <QueueTable
        receivingOnly={receivingOnly}
        // Own deliveries + other units' vehicles currently in this unit's slots (read-only rows).
        deliveries={unitDispatch.lentSlotRows?.length ? [...unitDispatch.active, ...unitDispatch.lentSlotRows] : unitDispatch.active}
        unit={unit}
        unitConfig={unitDispatch.unitConfig}
        onCall={onCall}
        onAction={onAction}
        onRecall={onRecall}
        actionLoading={actionLoading}
      />
      <UpcomingSection deliveries={unitDispatch.upcoming} unit={unit} unitConfig={unitDispatch.unitConfig} />
    </div>
  );
}
