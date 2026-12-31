import { useState } from 'react';
import { useDriverNotifications } from '../../driver-notifications/DriverNotificationsProvider';
import { getPushPlatformSupport } from '../../../lib/platform';
import { WifiOutlined } from '@ant-design/icons';
import { Button, Typography } from 'antd';

export default function TrackFooter() {
  const { enableNotifications } = useDriverNotifications();
  const [requested, setRequested] = useState(false);
  return (
    <div className="space-y-1.5 pb-2">
      {!requested && getPushPlatformSupport().supported && Notification.permission === 'default' &&
        <Button block onClick={() => { setRequested(true); enableNotifications(); }}>Bật thông báo gọi xe</Button>}
      <Typography.Text type="secondary" className="block text-center text-xs"><WifiOutlined /> Trang nhận trạng thái realtime khi có thay đổi.</Typography.Text>
    </div>
  );
}
