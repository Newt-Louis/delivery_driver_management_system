import { useEffect, useState, type ReactNode } from 'react';
import { Button, Card, Form, Input, QRCode, Result, Space, Spin, Typography } from 'antd';
import { getErrorMessage } from '../../../lib/errorMessage';
import { driverPhoneError } from '../../../lib/driverPhone';
import { fetchTrackSummary, verifyTrackPhone, type TrackSummary } from '../api';
import { prepareDriverAudio } from '../../driver-notifications/audio';
import { trackToken } from '../access';

export default function TrackAccessGate({ code, children }: { code: string; children: ReactNode }) {
  const [unlocked, setUnlocked] = useState(() => Boolean(trackToken(code)));
  const [summary, setSummary] = useState<TrackSummary | null>(null);
  const [loadError, setLoadError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const lock = (event: Event) => {
      if ((event as CustomEvent<string>).detail === code) {
        setUnlocked(false);
        setOpen(true);
      }
    };
    window.addEventListener('track-access-expired', lock);
    return () => window.removeEventListener('track-access-expired', lock);
  }, [code]);

  useEffect(() => {
    if (unlocked) return;
    let active = true;
    setLoadError('');
    fetchTrackSummary(code).then(data => { if (active) setSummary(data); }).catch(err => {
      if (active) setLoadError(getErrorMessage(err, 'Không thể tải chuyến. Vui lòng kiểm tra kết nối và thử lại.'));
    });
    return () => { active = false; };
  }, [code, attempt, unlocked]);

  async function verify() {
    const invalid = driverPhoneError(phone);
    if (invalid) { setError(invalid); return; }
    prepareDriverAudio();
    setBusy(true);
    setError('');
    try {
      await verifyTrackPhone(code, phone);
      setPhone('');
      setUnlocked(true);
    } catch (err) {
      setError(getErrorMessage(err, 'Chưa thể xác minh. Vui lòng thử lại.'));
    } finally { setBusy(false); }
  }

  if (unlocked) return children;
  if (loadError) return <Result status="warning" title={loadError} extra={<Button onClick={() => setAttempt(n => n + 1)}>Thử lại</Button>} />;
  if (!summary) return <div className="grid min-h-64 place-items-center"><Spin description="Đang tải mã đăng ký..." /></div>;
  return <main className="mx-auto w-full max-w-md px-4 py-6">
    <Card title="Mã đăng ký giao hàng">
      <Space orientation="vertical" size="large" className="w-full">
        <div className="flex flex-col items-center gap-3">
          <QRCode value={window.location.origin + '/track/' + encodeURIComponent(code)} bgColor="white" color="black" size={200} />
          <Typography.Text code copyable>{summary.registrationCode}</Typography.Text>
          <Typography.Text strong>Biển số xe · {summary.vehiclePlate}</Typography.Text>
        </div>
        {open ? <Form layout="vertical" onFinish={verify}>
          <Form.Item label="Số điện thoại đã đăng ký" htmlFor="track-phone" validateStatus={error ? 'error' : undefined}
            help={error ? <span role="alert">{error}</span> : undefined}>
            <Input id="track-phone" autoFocus type="tel" size="large" autoComplete="off" value={phone}
              maxLength={40} onChange={e => { setPhone(e.target.value); setError(''); }} />
          </Form.Item>
          <Button type="primary" block size="large" htmlType="submit" loading={busy}>Xác minh và xem chi tiết</Button>
        </Form> : <Button type="primary" block size="large" onClick={() => setOpen(true)}>Xem thêm</Button>}
      </Space>
    </Card>
  </main>;
}
