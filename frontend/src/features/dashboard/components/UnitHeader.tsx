import { Card, Statistic, Typography } from 'antd';
import AdaptiveGrid from '../../../components/AdaptiveGrid';
import type { UnitDispatch } from '../../../lib/types';

export default function UnitHeader({ unitDispatch }: { unitDispatch: UnitDispatch }) {
 const { stats: s, nextHour } = unitDispatch.insights;
 const items = [['Đã đặt', s.registered], ['Chờ gọi', s.waiting], ['Đã gọi', s.called], ['Nhận hàng', s.receiving], ['Slot xe tải', s.truckSlotsAvailable ?? s.truckDocksAvailable], ['Slot xe máy', s.mbSlotsAvailable ?? s.mbDocksAvailable]] as const;
 return (
   <Card className="mb-4">
     {nextHour.count > 0 && <Typography.Paragraph type="secondary">{nextHour.count} xe đến 1h tới</Typography.Paragraph>}
     {s.avgWaitMinutes !== null && <Typography.Paragraph type="secondary">Chờ TB: {s.avgWaitMinutes} phút</Typography.Paragraph>}
     <AdaptiveGrid minColumnWidth={120}>
       {items.map(([label, value]) => <Statistic key={label} title={label} value={value ?? '–'} />)}
     </AdaptiveGrid>
   </Card>
 );
}
