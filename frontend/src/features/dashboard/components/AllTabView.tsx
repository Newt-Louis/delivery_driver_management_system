import type { DashboardSummary, DeliveryRegistration, DispatchData } from '../../../lib/types';
import type { DeliveryLifecycleAction } from '../types';
import { getAllActiveDeliveries, getAllUpcomingDeliveries } from '../utils';
import QueueTable from './QueueTable';
import UpcomingSection from './UpcomingSection';
import AllTabOverview from './AllTabOverview';
interface Props { dispatch: DispatchData; summary?: DashboardSummary; onSuggestionAction: (id: string, slotId?: string) => void; onCall: (delivery: DeliveryRegistration, slotId?: string) => void; onAction: (id: string, action: DeliveryLifecycleAction) => void; onRecall: (delivery: DeliveryRegistration) => void; actionLoading: string | null; }
export default function AllTabView({ dispatch, summary, onSuggestionAction, onCall, onAction, onRecall, actionLoading }: Props) {
 const active = getAllActiveDeliveries(dispatch); const upcoming = getAllUpcomingDeliveries(dispatch); const configs = Object.fromEntries(Object.entries(dispatch).map(([unit, data]) => [unit, data.unitConfig]));
 const goodsOptions = Object.entries(dispatch).flatMap(([unit, data]) =>
   (data.goodsTypes ?? []).map(type => ({
     value: type.id,
     label: `${type.name} · ${data.unitConfig?.displayName ?? unit}`,
   }))
 );
 return <>
   <AllTabOverview dispatch={dispatch} summary={summary} onAction={onSuggestionAction} />
   <QueueTable title={`Tất cả xe đang điều phối (${active.length})`} goodsOptions={goodsOptions}
     deliveries={active} unitConfigsByUnit={configs} onCall={onCall} onAction={onAction} onRecall={onRecall} actionLoading={actionLoading} />
   <UpcomingSection goodsOptions={goodsOptions} deliveries={upcoming} unitConfigsByUnit={configs} />
 </>;
}
