import { Alert, Button, Card, Space } from 'antd';
import type { UnitDispatch } from '../../../lib/types';

export default function AICard({ unitDispatch, onAction }: { unitDispatch: UnitDispatch; onAction?: (id: string, slotId?: string) => void }) {
  const { alerts, recommendations } = unitDispatch.insights;
  if (!alerts.length && !recommendations.length) return null;

  return (
    <Card title="Gợi ý điều phối" size="small" className="mb-4">
      <Space orientation="vertical" style={{ width: '100%' }}>
        {alerts.filter(a => a.level === 'critical' || a.level === 'warning').map(({ level, message, deliveryId }) => (
          <Alert
            key={`alert:${deliveryId ?? message}`}
            type={level === 'critical' ? 'error' : 'warning'}
            showIcon
            title={message}
            action={onAction && deliveryId && <Button onClick={() => onAction(deliveryId)} size="small">Xử lý</Button>}
          />
        ))}
        {recommendations.map(({ kind, message, deliveryId, slotId }) => (
          <Alert
            key={deliveryId ? `recommendation:${deliveryId}:${slotId ?? ''}` : `summary:${kind ?? message}`}
            type="info"
            showIcon
            title={message}
            action={onAction && deliveryId && <Button type="primary" onClick={() => onAction(deliveryId, slotId)} size="small">Gọi ngay</Button>}
          />
        ))}
      </Space>
    </Card>
  );
}
