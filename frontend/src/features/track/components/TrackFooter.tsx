import { WifiOutlined } from '@ant-design/icons';
import { Typography } from 'antd';

export default function TrackFooter() {
  return (
    <div className="space-y-1.5 pb-2">
      <Typography.Text type="secondary" className="block text-center text-xs"><WifiOutlined /> Trang nhận trạng thái realtime khi có thay đổi.</Typography.Text>
    </div>
  );
}
