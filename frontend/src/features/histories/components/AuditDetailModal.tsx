import { Descriptions, Modal } from 'antd';
import type { AuditLogItem } from '../types';
import { actorTypeLabel, auditActionLabel, auditTargetLabel, formatDateTime } from '../formatters';
import { JsonBlock } from './TableParts';
export default function AuditDetailModal({ item, onClose }: { item: AuditLogItem; onClose: () => void }) {
 return <Modal open title="Chi tiết nhật ký thao tác" onCancel={onClose} footer={null} width={720}><Descriptions column={{ xs: 1, sm: 2 }} size="small" items={[{ key: 'date', label: 'Thời gian', children: formatDateTime(item.createdAt, 'medium') }, { key: 'actor', label: 'Người thực hiện', children: item.actorLabel ?? '—' }, { key: 'type', label: 'Loại người thực hiện', children: actorTypeLabel(item.actorType) }, { key: 'action', label: 'Hành động', children: auditActionLabel(item.action) }, { key: 'target', label: 'Đối tượng', children: auditTargetLabel(item.targetType) }, ...(item.targetId ? [{ key: 'id', label: 'Mã đối tượng', children: item.targetId }] : [])]} /><JsonBlock label="Dữ liệu trước khi thay đổi" data={item.before} /><JsonBlock label="Dữ liệu sau khi thay đổi" data={item.after} /><JsonBlock label="Thông tin bổ sung" data={item.metadata} /></Modal>;
}
