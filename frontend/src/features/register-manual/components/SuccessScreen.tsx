import { useEffect, useState } from 'react';
import { DownloadOutlined, PrinterOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Result, Space, Spin, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import { AUTO_TRACK_SECONDS } from '../constants';
import type { SuccessInfo } from '../types';
import { saveDeliverySession } from '../../../lib/session';

type SuccessScreenProps = {
  info: SuccessInfo;
  onReset: () => void;
};

// The qrcode renderer accepts only #RRGGBB(A) color input, unlike CSS canvas colors.
function qrcodeHex(digits: string) {
  return `${String.fromCharCode(35)}${digits}`;
}

export default function SuccessScreen({ info, onReset }: SuccessScreenProps) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const [qrGenerationAttempt, setQrGenerationAttempt] = useState(0);
  const [secondsToTrack, setSecondsToTrack] = useState(AUTO_TRACK_SECONDS);
  const navigate = useNavigate();

  const trackPath = `/track/${info.code}`;
  const trackUrl = `${window.location.origin}${trackPath}`;

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    saveDeliverySession(info.code);
  }, [info.code]);

  useEffect(() => {
    let disposed = false;
    setQrDataUrl('');
    setQrError('');
    QRCode.toDataURL(trackUrl, {
      width: 320,
      margin: 2,
      color: { dark: qrcodeHex('1C1C1C'), light: qrcodeHex('ffffff') },
      errorCorrectionLevel: 'M',
    }).then((dataUrl) => {
      if (!disposed) setQrDataUrl(dataUrl);
    }).catch(() => {
      if (!disposed) setQrError('Không thể tạo mã QR. Vui lòng thử lại.');
    });
    return () => { disposed = true; };
  }, [trackUrl, qrGenerationAttempt]);

  useEffect(() => {
    setSecondsToTrack(AUTO_TRACK_SECONDS);

    const interval = window.setInterval(() => {
      setSecondsToTrack((s) => Math.max(0, s - 1));
    }, 1000);
    const timeout = window.setTimeout(() => {
      navigate(trackPath, { replace: true });
    }, AUTO_TRACK_SECONDS * 1000);

    return () => {
      window.clearInterval(interval);
      window.clearTimeout(timeout);
    };
  }, [navigate, trackPath]);

  function downloadQR() {
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `QR-${info.code}.png`;
    link.click();
  }

  return <main className="mx-auto w-full max-w-lg px-4 py-6">
    <Card>
      <Result status="success" title="Đăng ký thành công" />
      <Space orientation="vertical" size="large" className="w-full">
        <div className="flex flex-col items-center gap-3">
          {qrDataUrl ? <img src={qrDataUrl} width={224} height={224} alt="Mã QR check-in" /> :
            qrError ? <Alert type="error" title={qrError} action={<Button onClick={() => setQrGenerationAttempt(n => n + 1)}>Thử lại</Button>} /> : <Spin />}
          <Typography.Text code copyable>{info.code}</Typography.Text>
          <Typography.Text strong>Biển số xe · {info.vehiclePlate}</Typography.Text>
        </div>
        <div className="grid grid-cols-2 gap-3 print:hidden">
          <Button disabled={!qrDataUrl} icon={<DownloadOutlined />} onClick={downloadQR}>Tải QR</Button>
          <Button disabled={!qrDataUrl} icon={<PrinterOutlined />} onClick={() => window.print()}>In phiếu</Button>
        </div>
        <Button className="print:hidden" type="primary" size="large" block onClick={() => navigate(trackPath)}>
          Theo dõi hành trình ({secondsToTrack}s)
        </Button>
        <Button className="print:hidden" block onClick={onReset}>Đăng ký chuyến khác</Button>
      </Space>
    </Card>
  </main>;
}
