import { ChangeEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { IScannerControls } from '@zxing/browser';
import { Link } from 'react-router-dom';
import { ArrowRightOutlined, CameraOutlined, CheckCircleFilled, LoadingOutlined, UploadOutlined } from '@ant-design/icons';
import { Alert, AutoComplete, Button, Card, Col, ConfigProvider, Descriptions, Empty, Form, Input, Modal, Radio, Row, Space, Spin, Steps, Typography, theme } from 'antd';
import { useToast } from '../context/ToastContext';
import BusinessLocationSelectorModal from '../components/BusinessLocationSelectorModal';
import { useRegistrationLocation } from '../features/register-manual/hooks/useRegistrationLocation';
import {
  getUnitConfig,
  checkAutoWarehouseVendor,
  getAutoWarehouseVendorSuggestions,
  quickVerifyOrderCode,
  registerDelivery,
  type AutoWarehouseVendorSuggestion,
  type QuickVerifyResponse,
} from '../features/register-manual/api';
import SuccessScreen from '../features/register-manual/components/SuccessScreen';
import SavedTrips from '../features/driver-notifications/SavedTrips';
import { isSundayDate } from '../features/register-manual/utils/date';
import type { SuccessInfo } from '../features/register-manual/types';
import type { GoodsType, UnitConfig, VehicleType } from '../lib/types';
import { createScanHints } from '../features/register-manual/utils/scanner';
import { canOfferManualRegistration } from '../features/register-manual/quickVerifyErrors';
import { normalizeVehiclePlateInput, vehiclePlateError, VEHICLE_PLATE_EXAMPLE } from '../lib/vehiclePlate';
import { driverPhoneError, normalizeDriverPhoneInput } from '../lib/driverPhone';

type Step = 1 | 2 | 3;

type QuickForm = {
  driverName: string;
  driverPhone: string;
  vehiclePlate: string;
  vehicleType: VehicleType | '';
  vendorCode: string;
  vendorName: string;
  deliveryDate: string;
  goodsType: GoodsType | '';
};

type GoodsOption = {
  value: GoodsType;
  title: string;
  hint: string;
};

const GOODS_LABEL: Record<GoodsType, string> = {
  FRESH_FOOD: 'Hàng bảo quản nhiệt độ',
  AUTO_WAREHOUSE: 'Kho tự động',
  GENERAL_GOODS: 'Hàng hóa thông thường',
  THI_CONG: 'Thi công',
};

const VEHICLE_LABEL: Record<VehicleType, string> = {
  TRUCK: 'Xe tải',
  MOTORBIKE: 'Xe máy',
};

function normalizeOrderCode(value: string) {
  return value.trim().replace(/[^A-Za-z0-9]/g, '');
}

function isPoCode(value: string) {
  return /^450\d{7}$/.test(value);
}

function isConstructionCode(value: string) {
  return /^[A-Za-z0-9]{5}$/.test(value) && /[A-Za-z]/.test(value);
}

function extractScannedOrderCode(raw: string) {
  const value = raw.trim();
  const candidates: string[] = [];

  try {
    const url = new URL(value);
    ['code', 'orderCode', 'poNumber', 'registrationCode'].forEach((key) => {
      const param = url.searchParams.get(key);
      if (param) candidates.push(param);
    });
    const lastPathPart = url.pathname.split('/').filter(Boolean).pop();
    if (lastPathPart) candidates.push(lastPathPart);
  } catch {
    // Plain barcode/QR content is the common path.
  }

  candidates.push(value);
  candidates.push(...(value.match(/450\d{7}/g) ?? []));
  candidates.push(...(value.match(/[A-Za-z0-9]{5,}/g) ?? []));

  for (const candidate of candidates) {
    const cleaned = normalizeOrderCode(candidate);
    if (isPoCode(cleaned) || isConstructionCode(cleaned)) return cleaned;
  }

  return normalizeOrderCode(value);
}

function scannerErrorMessage(error: unknown) {
  const name = (error as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return 'Trình duyệt chưa được cấp quyền camera.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'Không tìm thấy camera trên thiết bị này.';
  if (name === 'NotReadableError' || name === 'TrackStartError') return 'Camera đang được ứng dụng khác sử dụng.';
  if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost') {
    return 'Camera cần HTTPS hoặc localhost để hoạt động.';
  }
  return 'Không mở được camera. Vui lòng thử lại.';
}


function formatDate(value?: string) {
  if (!value) return 'Chưa chọn';
  const [year, month, day] = value.split('-');
  if (!year || !month || !day) return value;
  return `${day}/${month}/${year}`;
}

function errorMessage(err: unknown, fallback: string) {
  const data = (err as { response?: { data?: { message?: string; error?: string } } })?.response?.data;
  return data?.message ?? data?.error ?? fallback;
}

const vehicleTypeRequiredMessage = 'Vui lòng chọn loại xe giao hàng.';

function emptyForm(): QuickForm {
  return {
    driverName: '',
    driverPhone: '',
    vehiclePlate: '',
    vendorCode: '',
    vendorName: '',
    deliveryDate: '',
    vehicleType: '',
    goodsType: '',
  };
}

export default function Register() {
  const toast = useToast();
  const { token } = theme.useToken();
  const [step, setStep] = useState<Step>(1);
  const [orderCode, setOrderCode] = useState('');
  const [verified, setVerified] = useState<QuickVerifyResponse | null>(null);
  const [form, setForm] = useState<QuickForm>(emptyForm);
  const [verifying, setVerifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [vehicleTypeTouched, setVehicleTypeTouched] = useState(false);
  const [plateTouched, setPlateTouched] = useState(false);
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [unitConfig, setUnitConfig] = useState<UnitConfig | null>(null);
  const [unitConfigLoading, setUnitConfigLoading] = useState(false);
  const [unitConfigMsg, setUnitConfigMsg] = useState('');
  const [success, setSuccess] = useState<SuccessInfo | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerStatus, setScannerStatus] = useState('');
  const [orderCodeNotFound, setOrderCodeNotFound] = useState(false);
  // Location the driver chose in the header (or the account location for logged-in staff).
  const registrationLocation = useRegistrationLocation();
  const [locationRequired, setLocationRequired] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [manualFallback, setManualFallback] = useState(false);
  const [vendorSuggestions, setVendorSuggestions] = useState<AutoWarehouseVendorSuggestion[]>([]);
  const [vendorSuggestionsLoading, setVendorSuggestionsLoading] = useState(false);
  const [vendorCheck, setVendorCheck] = useState<{ key: string; status: 'checking' | 'match' | 'nomatch' | 'error' } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scannerControlsRef = useRef<IScannerControls | null>(null);
  const scanHandledRef = useRef(false);

  const normalizedCode = useMemo(() => normalizeOrderCode(orderCode), [orderCode]);
  const constructionCodeLooksSupported = isConstructionCode(normalizedCode);
  const codeLooksSupported = isPoCode(normalizedCode) || constructionCodeLooksSupported;
  const isConstruction = verified?.kind === 'CONSTRUCTION';
  const effectiveGoodsType = isConstruction ? form.goodsType : (verified?.goodsType ?? '');
  // Vendor data returned by the verified code is authoritative; only empty fields stay editable.
  const vendorCodeLocked = Boolean(verified?.vendorCode);
  const vendorNameLocked = Boolean(verified?.vendorName);
  const vendorCheckKey = JSON.stringify([form.vendorCode.trim().toUpperCase(), verified?.receivingUnit, verified?.businessLocationId, verified?.unitConfigId]);
  useEffect(() => {
    const code = form.vendorCode.trim();
    const unit = verified?.receivingUnit;
    const businessLocationId = verified?.businessLocationId;
    const unitConfigId = verified?.unitConfigId;
    if (step !== 3 || !code || !unit || !businessLocationId || !unitConfigId) return;

    let cancelled = false;
    setVendorCheck({ key: vendorCheckKey, status: 'checking' });
    checkAutoWarehouseVendor(code, unit, { businessLocationId, unitConfigId })
      .then((result) => {
        if (!cancelled) setVendorCheck({ key: vendorCheckKey, status: result.isAutoWarehouse ? 'match' : 'nomatch' });
      })
      .catch(() => {
        if (!cancelled) setVendorCheck({ key: vendorCheckKey, status: 'error' });
      });
    return () => { cancelled = true; };
  }, [form.vendorCode, step, vendorCheckKey, verified?.receivingUnit, verified?.businessLocationId, verified?.unitConfigId]);

  const currentVendorStatus = form.vendorCode.trim()
    ? (vendorCheck?.key === vendorCheckKey ? vendorCheck.status : 'checking')
    : 'nomatch';
  const reviewGoodsLabel = currentVendorStatus === 'checking' ? 'Đang kiểm tra nhà cung cấp...'
    : currentVendorStatus === 'error' ? 'Chưa xác định, sẽ kiểm tra khi đăng ký'
      : currentVendorStatus === 'match' ? GOODS_LABEL.AUTO_WAREHOUSE
        : effectiveGoodsType ? GOODS_LABEL[effectiveGoodsType] : 'Chưa chọn';
  useEffect(() => {
    const query = form.vendorCode.trim();
    const businessLocationId = verified?.businessLocationId;
    const unitConfigId = verified?.unitConfigId;
    setVendorSuggestions([]);
    if (step !== 2 || vendorCodeLocked || query.length < 2 || !businessLocationId || !unitConfigId) {
      setVendorSuggestionsLoading(false);
      return;
    }

    let cancelled = false;
    setVendorSuggestionsLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const vendors = await getAutoWarehouseVendorSuggestions(query, { businessLocationId, unitConfigId });
        if (!cancelled) setVendorSuggestions(vendors);
      } catch {
        if (!cancelled) setVendorSuggestions([]);
      } finally {
        if (!cancelled) setVendorSuggestionsLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [form.vendorCode, step, vendorCodeLocked, verified?.businessLocationId, verified?.unitConfigId]);

  const vendorOptions = vendorSuggestions.map((vendor) => ({
    value: vendor.vendorCode,
    label: <div className="py-1"><Typography.Text strong>{vendor.vendorCode}</Typography.Text><Typography.Text type="secondary" className="block text-xs">{vendor.vendorName}</Typography.Text></div>,
    vendor,
  }));
  const goodsOptions = useMemo(() => {
    if (!unitConfig) return [];
    const options: GoodsOption[] = [];
    if (unitConfig.freshFoodEnabled) {
      options.push({ value: 'FRESH_FOOD', title: 'Hàng bảo quản nhiệt độ', hint: unitConfig.sundayFreshFoodOnly ? 'Cả Chủ nhật' : '' });
    }
    if (unitConfig.generalGoodsEnabled) {
      options.push({ value: 'GENERAL_GOODS', title: 'Hàng thường', hint: unitConfig.sundayFreshFoodOnly ? 'Không nhận CN' : '' });
    }
    if (unitConfig.thiCongEnabled) {
      options.push({ value: 'THI_CONG', title: 'Thi công', hint: '' });
    }
    return options;
  }, [unitConfig]);

  useEffect(() => {
    if (!verified || !isConstruction) {
      setUnitConfig(null);
      setUnitConfigMsg('');
      setUnitConfigLoading(false);
      return;
    }

    let cancelled = false;
    setUnitConfigLoading(true);
    setUnitConfigMsg('');
    getUnitConfig(verified.receivingUnit, {
      businessLocationId: verified.businessLocationId,
      unitConfigId: verified.unitConfigId,
    })
      .then((config) => {
        if (cancelled) return;
        setUnitConfig(config);
      })
      .catch(() => {
        if (cancelled) return;
        setUnitConfig(null);
        setUnitConfigMsg('Không tải được loại hàng đang mở cho đơn vị này.');
      })
      .finally(() => {
        if (!cancelled) setUnitConfigLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isConstruction, verified]);

  function stopScanner() {
    scannerControlsRef.current?.stop();
    scannerControlsRef.current = null;

    const stream = videoRef.current?.srcObject;
    if (stream instanceof MediaStream) {
      stream.getTracks().forEach((track) => track.stop());
    }
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  function applyScannedCode(raw: string, successMessage: string) {
    const scannedCode = extractScannedOrderCode(raw);
    if (!scannedCode) {
      setScannerStatus('Không đọc được mã.');
      return;
    }

    setOrderCode(scannedCode);
    setOrderCodeNotFound(false);
    setManualFallback(false);
    setVerified(null);
    setUnitConfig(null);
    setUnitConfigMsg('');
    setStep(1);
    toast.success(`${successMessage}: ${scannedCode}`);
    stopScanner();
    setScannerOpen(false);
  }

  async function handleImageCodeFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const imageUrl = URL.createObjectURL(file);
    setScannerStatus('Đang đọc mã trong ảnh...');

    try {
      const [browser, library] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
      const reader = new browser.BrowserMultiFormatReader(createScanHints(library), {
        delayBetweenScanAttempts: 250,
        delayBetweenScanSuccess: 500,
        tryPlayVideoTimeout: 5000,
      });
      const result = await reader.decodeFromImageUrl(imageUrl);
      applyScannedCode(result.getText(), 'Đã đọc mã từ ảnh');
    } catch {
      const message = 'Không tìm thấy QR hoặc Barcode rõ ràng trong ảnh. Vui lòng chọn ảnh khác hoặc quét trực tiếp.';
      setScannerStatus(message);
      toast.error(message);
    } finally {
      URL.revokeObjectURL(imageUrl);
    }
  }

  useEffect(() => {
    if (!scannerOpen) return;

    const video = videoRef.current;
    if (!video) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerStatus('Trình duyệt không hỗ trợ camera.');
      return;
    }

    let active = true;
    scanHandledRef.current = false;
    setScannerStatus('Đang mở camera...');

    Promise.all([import('@zxing/browser'), import('@zxing/library')])
      .then(([browser, library]) => {
        if (!active) return null;
        const reader = new browser.BrowserMultiFormatReader(createScanHints(library), {
          delayBetweenScanAttempts: 250,
          delayBetweenScanSuccess: 500,
          tryPlayVideoTimeout: 5000,
        });

        return reader.decodeFromConstraints(
          {
            audio: false,
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
          },
          video,
          (result, _error, controls) => {
            if (!active || scanHandledRef.current) return;
            scannerControlsRef.current = controls;

            if (!result) return;
            scanHandledRef.current = true;
            applyScannedCode(result.getText(), 'Đã quét mã');
          },
        );
      })
      .then((controls) => {
        if (!controls) return;
        if (!active) {
          controls.stop();
          return;
        }
        scannerControlsRef.current = controls;
        setScannerStatus('Đang quét...');
      })
      .catch((error) => {
        if (!active) return;
        const message = scannerErrorMessage(error);
        setScannerStatus(message);
        toast.error(message);
      });

    return () => {
      active = false;
      stopScanner();
    };
  }, [scannerOpen, toast]);

  function setField<K extends keyof QuickForm>(key: K, value: QuickForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function handleOrderCodeChange(value: string) {
    setOrderCode(value.replace(/\s/g, ''));
    setOrderCodeNotFound(false);
    setManualFallback(false);
  }

  useEffect(() => {
    if (registrationLocation.businessLocationId) {
      setLocationRequired(false);
      setLocationModalOpen(false);
    }
  }, [registrationLocation.businessLocationId]);

  async function handleVerify(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    setManualFallback(false);
    if (!normalizedCode) {
      setOrderCodeNotFound(false);
      toast.error('Vui lòng nhập mã PO hoặc mã Thi Công.');
      return;
    }
    if (!codeLooksSupported) {
      setOrderCodeNotFound(false);
      toast.error('Mã PO cần có 10 chữ số và bắt đầu bằng 450, mã Thi Công gồm đúng 5 ký tự chữ/số và không được toàn số.');
      return;
    }
    // Frontend-only guard: show it under the input like a required field, no toast.
    const businessLocationId = registrationLocation.businessLocationId;
    if (!businessLocationId) {
      setOrderCodeNotFound(false);
      setLocationRequired(true);
      return;
    }
    setLocationRequired(false);

    setVerifying(true);
    try {
      // Backend checks the code belongs to this location (else 404 "Mã … không tồn tại." → toast below).
      const data = await quickVerifyOrderCode(normalizedCode, businessLocationId);
      setOrderCodeNotFound(false);
      setVerified(data);
      setVehicleTypeTouched(false);
      setForm({
        ...emptyForm(),
        vendorCode: data.vendorCode ?? '',
        vendorName: data.vendorName ?? '',
        deliveryDate: data.deliveryDate,
        goodsType: data.kind === 'CONSTRUCTION' ? '' : data.goodsType,
      });
      setUnitConfig(null);
      setUnitConfigMsg('');
      setStep(2);
      toast.success(data.kind === 'PO' ? 'Mã PO hợp lệ.' : 'Mã Thi Công hợp lệ.');
    } catch (err) {
      setVerified(null);
      setManualFallback(canOfferManualRegistration(err));
      const message = errorMessage(err, 'Không thể kiểm tra mã lúc này. Vui lòng thử lại.');
      setOrderCodeNotFound(/không tồn tại/i.test(message));
      toast.error(message);
    } finally {
      setVerifying(false);
    }
  }

  function validateDetails() {
    if (!verified) return false;
    if (!form.deliveryDate) {
      toast.error('Không xác định được ngày giao hàng. Vui lòng kiểm tra lại mã.');
      return false;
    }
    if (isConstruction && !form.goodsType) {
      toast.error('Vui lòng chọn loại hàng giao.');
      return false;
    }
    if (unitConfig?.sundayFreshFoodOnly && isSundayDate(form.deliveryDate) && effectiveGoodsType && effectiveGoodsType !== 'FRESH_FOOD') {
      toast.error('Chủ nhật chỉ nhận hàng bảo quản nhiệt độ.');
      return false;
    }
    if (!form.vehicleType) {
      setVehicleTypeTouched(true);
      toast.error(vehicleTypeRequiredMessage);
      return false;
    }
    const phoneMessage = driverPhoneError(form.driverPhone);
    if (phoneMessage) {
      setPhoneTouched(true);
      toast.error(phoneMessage);
      return false;
    }
    const plateMessage = vehiclePlateError(form.vehiclePlate, form.vehicleType);
    if (plateMessage) {
      setPlateTouched(true);
      toast.error(plateMessage);
      return false;
    }
    return true;
  }

  function goReview() {
    if (!validateDetails()) return;
    setVendorCheck(null);
    setStep(3);
  }

  async function submitRegistration() {
    if (!verified || !validateDetails()) return;
    // Guards before sending (the backend re-checks the same rules against the verification token).
    const businessLocationId = registrationLocation.businessLocationId;
    if (!businessLocationId) {
      if (registrationLocation.canSelect) setLocationModalOpen(true);
      else toast.error('Tài khoản chưa có khu vực vận hành.');
      return;
    }
    if (businessLocationId !== verified.businessLocationId) {
      toast.error(verified.kind === 'PO' ? 'Mã PO không tồn tại ở khu vực này. Vui lòng chọn lại khu vực!' : 'Mã Thi Công không tồn tại ở khu vực này. Vui lòng chọn lại khu vực!');
      setVerified(null);
      setOrderCodeNotFound(true);
      setStep(1);
      return;
    }
    const submitGoodsType = effectiveGoodsType || verified.goodsType;

    setSubmitting(true);
    try {
      const plate = normalizeVehiclePlateInput(form.vehiclePlate);
      const res = await registerDelivery({
        businessLocationId,
        unitConfigId: verified.unitConfigId,
        vendorName: form.vendorName.trim(),
        driverName: form.driverName.trim(),
        driverPhone: normalizeDriverPhoneInput(form.driverPhone),
        vehiclePlate: plate,
        vehicleType: form.vehicleType,
        receivingUnit: verified.receivingUnit,
        goodsType: submitGoodsType,
        poNumber: verified.orderCode,
        vendorCode: form.vendorCode.trim() || undefined,
        deliveryDate: form.deliveryDate,
        quickVerificationToken: verified.verificationToken,
        note: verified.kind === 'CONSTRUCTION' && verified.title ? verified.title : undefined,
      });

      setSuccess({
        code: res.registrationCode,
        referenceCode: verified.orderCode,
        vehiclePlate: plate,
        vendorName: form.vendorName.trim(),
        driverName: form.driverName.trim(),
        receivingUnit: verified.receivingUnit,
        unitDisplayName: verified.unitDisplayName,
        unitIcon: verified.unitIcon ?? '',
        unitLogoUrl: verified.unitLogoUrl,
        goodsType: res.goodsType,
        goodsTypeName: GOODS_LABEL[res.goodsType],
        vehicleType: form.vehicleType,
        requestedTime: formatDate(form.deliveryDate),
        locationName: verified.businessLocationName,
      });
      toast.success('Đăng ký giao hàng thành công.');
    } catch (err) {
      toast.error(errorMessage(err, 'Đăng ký thất bại. Vui lòng thử lại.'));
    } finally {
      setSubmitting(false);
    }
  }

  function resetFlow() {
    setStep(1);
    setOrderCode('');
    setOrderCodeNotFound(false);
    setManualFallback(false);
    setVerified(null);
    setForm(emptyForm());
    setPlateTouched(false);
    setPhoneTouched(false);
    setUnitConfig(null);
    setUnitConfigMsg('');
    setSuccess(null);
  }

  const vehicleTypeError = vehicleTypeTouched && !form.vehicleType;
  const plateErrorText = plateTouched ? vehiclePlateError(form.vehiclePlate, form.vehicleType) : '';
  const phoneErrorText = phoneTouched ? driverPhoneError(form.driverPhone) : '';

  if (success) {
    return <SuccessScreen info={success} onReset={resetFlow} />;
  }


  return (
    <main className="flex flex-1 bg-[var(--dqm-color-bg-layout)] px-4 py-6 sm:px-6 md:py-10">
      <div className="mx-auto w-full max-w-3xl">
        <Space orientation="vertical" size="large" className="w-full">
          <SavedTrips />
          <div className="justify-items-center">
            <Typography.Title level={1} className="!mb-2 !text-3xl sm:!text-4xl">Hệ thống điều phối giao hàng Thiso</Typography.Title>
            <Typography.Paragraph type="secondary" className="!mb-0 !max-w-2xl !text-base ">
              Nhập mã PO hoặc mã Thi Công để hệ thống kiểm tra nhanh thông tin đơn vị nhận, địa điểm và loại hàng trước khi đăng ký.
            </Typography.Paragraph>
          </div>

          <Card>
            <Steps
              current={step - 1}
              size="small"
              responsive
              className="mb-8"
              items={[{ title: 'Kiểm tra mã' }, { title: 'Thông tin xe' }, { title: 'Xác nhận' }]}
            />

            {step === 1 && (
              <Form layout="vertical" onFinish={() => { void handleVerify(); }} requiredMark={false}>
                {manualFallback && <Alert className="mb-4" type="warning" showIcon title="Chưa thể kiểm tra mã lúc này"
                  description={<Space orientation="vertical" size="small"><Typography.Text>Bạn có thể tiếp tục bằng cách đăng ký thủ công.</Typography.Text><Link to="/register-manual"><Button color="cyan" variant="solid" size="large">Đăng ký thủ công</Button></Link></Space>} />}
                <Form.Item
                  label="Mã PO / Thi Công"
                  validateStatus={orderCodeNotFound || locationRequired ? 'error' : undefined}
                  help={locationRequired ? 'Vui lòng chọn địa điểm giao hàng ở thanh tiêu đề (góc trên bên trái) trước khi kiểm tra mã.' : undefined}
                >
                  <Space.Compact block>
                    <Input
                      id="home-order-code"
                      size="large"
                      value={orderCode}
                      onChange={(event) => handleOrderCodeChange(event.target.value)}
                      placeholder="VD: 4500771144 hoặc AbCdE"
                      autoComplete="off"
                      autoCapitalize="none"
                      className="font-mono tracking-wide"
                    />
                    <Button type="primary" size="large" htmlType="submit" loading={verifying} icon={<ArrowRightOutlined />} iconPlacement="end">
                      Kiểm tra
                    </Button>
                  </Space.Compact>
                </Form.Item>
                <Button block size="large" icon={<CameraOutlined />} onClick={() => setScannerOpen(true)}>
                  Quét QR hoặc Barcode tại đây
                </Button>
                <div className="mt-6 text-center">
                  <Typography.Title level={4}>Hoặc</Typography.Title>
                  <Link to="/register-manual" className="block">
                    <Button color="cyan" variant="solid" size="large" block style={{ minHeight: 64, fontSize: '20px' }}>Đăng ký thủ công</Button>
                  </Link>
                </div>
              </Form>
            )}

            {step === 2 && verified && (
              <Space orientation="vertical" size="large" className="w-full">
                <Alert
                  type="success"
                  showIcon
                  title={verified.kind === 'PO' ? 'Mã PO xác thực thành công' : 'Mã Thi Công xác thực thành công'}
                  description={<><Typography.Text>{verified.orderCode}</Typography.Text> - {verified.unitDisplayName} · {verified.businessLocationName}{effectiveGoodsType ? ` · ${GOODS_LABEL[effectiveGoodsType]}` : ''}</>}
                />

                <Descriptions bordered size="small" column={1} items={[{ key: 'delivery-date', label: 'Ngày giao hàng', children: formatDate(form.deliveryDate) }]} />
                {isConstruction && (
                  <Space orientation="vertical" size="middle" className="w-full">
                    <div>
                      <Typography.Text strong>Loại hàng bạn giao</Typography.Text>
                      <div className="mt-2">
                        {unitConfigLoading && <div className="py-4 text-center"><Spin description="Đang tải loại hàng..." /></div>}
                        {unitConfigMsg && <Alert type="warning" showIcon title={unitConfigMsg} />}
                        {!unitConfigLoading && !unitConfigMsg && goodsOptions.length > 0 && (
                          <Row gutter={[12, 12]}>{goodsOptions.map((option) => (
                            <Col key={option.value} xs={24} sm={8} className="flex">
                              <Button type="default" aria-pressed={form.goodsType === option.value} onClick={() => setField('goodsType', option.value)} className={`selection-card-button !h-full !w-full !whitespace-normal !py-3 !text-left ${form.goodsType === option.value ? 'selection-card-button-selected' : ''}`}>
                                {form.goodsType === option.value && <CheckCircleFilled className="selection-card-check" aria-hidden />}
                                <Space orientation="vertical" size={2}><Typography.Text strong>{option.title}</Typography.Text>{option.hint && <Typography.Text type="secondary">{option.hint}</Typography.Text>}</Space>
                              </Button>
                            </Col>
                          ))}</Row>
                        )}
                        {!unitConfigLoading && !unitConfigMsg && goodsOptions.length === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Đơn vị này chưa mở loại hàng nào để đăng ký." />}
                      </div>
                    </div>
                  </Space>
                )}

                <Form layout="vertical" requiredMark="optional">
                  <Form.Item
                    label="Loại xe giao hàng"
                    required
                    className="!mb-4"
                    validateStatus={vehicleTypeError ? 'error' : undefined}
                    help={vehicleTypeError ? <div className="pt-2 pb-4">{vehicleTypeRequiredMessage}</div> : undefined}
                  >
                    <ConfigProvider theme={{ components: { Radio: {
                      buttonBg: token.colorBgContainer,
                      ...(form.vehicleType === 'MOTORBIKE' ? {
                        buttonSolidCheckedBg: token.volcano6,
                        buttonSolidCheckedHoverBg: token.volcano5,
                        buttonSolidCheckedActiveBg: token.volcano7,
                      } : {}),
                    } } }}>
                      <Radio.Group size="large" className="register-vehicle-options font-medium" block aria-required="true" aria-invalid={vehicleTypeError} aria-label="Loại xe giao hàng" value={form.vehicleType || undefined} onChange={(event) => setField('vehicleType', event.target.value)} options={[
                        { label: 'Xe tải', value: 'TRUCK', style: { flex: 1, textAlign: 'center' } },
                        { label: 'Xe máy', value: 'MOTORBIKE', style: { flex: 1, textAlign: 'center' } },
                      ]} optionType="button" buttonStyle="solid" />
                    </ConfigProvider>
                  </Form.Item>
                  <Row gutter={[16, 0]}>
                    <Col xs={24} sm={12}><Form.Item label="Tên tài xế"><Input value={form.driverName} onChange={(event) => setField('driverName', event.target.value)} placeholder="Nguyễn Văn A" autoComplete="name" /></Form.Item></Col>
                    <Col xs={24} sm={12}><Form.Item
                      label="Số điện thoại"
                      required
                      validateStatus={phoneErrorText ? 'error' : undefined}
                      help={phoneErrorText || undefined}
                    ><Input value={form.driverPhone} onChange={(event) => setField('driverPhone', normalizeDriverPhoneInput(event.target.value))} onBlur={() => setPhoneTouched(true)} placeholder="0857382937" inputMode="tel" autoComplete="tel" /></Form.Item></Col>
                    <Col xs={24} sm={12}><Form.Item
                      label="Biển số xe"
                      required
                      validateStatus={plateErrorText ? 'error' : undefined}
                      help={plateErrorText || undefined}
                    ><Input value={form.vehiclePlate} onChange={(event) => setField('vehiclePlate', normalizeVehiclePlateInput(event.target.value))} onBlur={() => setPlateTouched(true)} placeholder={form.vehicleType ? VEHICLE_PLATE_EXAMPLE[form.vehicleType] : VEHICLE_PLATE_EXAMPLE.TRUCK} autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} className="font-mono uppercase" /></Form.Item></Col>
                    <Col xs={24} sm={12}><Form.Item label="Mã NCC"><AutoComplete
                      value={form.vendorCode}
                      disabled={vendorCodeLocked}
                      options={vendorOptions}
                      filterOption={false}
                      notFoundContent={vendorSuggestionsLoading ? <Space><LoadingOutlined />Đang tìm NCC...</Space> : null}
                      onChange={(value) => setField('vendorCode', value.toUpperCase().replace(/\s/g, ''))}
                      onSelect={(_value, option) => {
                        const vendor = (option as { vendor?: AutoWarehouseVendorSuggestion }).vendor;
                        if (vendor) setForm((current) => ({ ...current, vendorCode: vendor.vendorCode, vendorName: vendorNameLocked ? current.vendorName : vendor.vendorName }));
                      }}
                    ><Input placeholder="08723875" autoComplete="off" className="font-mono" /></AutoComplete></Form.Item></Col>
                    <Col span={24}><Form.Item label="Tên NCC / Công ty"><Input value={form.vendorName} disabled={vendorNameLocked} onChange={(event) => setField('vendorName', event.target.value)} placeholder="Công ty TNHH ABC" autoComplete="organization" /></Form.Item></Col>
                  </Row>
                </Form>
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between"><Button onClick={() => setStep(1)}>Nhập mã khác</Button><Button type="primary" icon={<ArrowRightOutlined />} iconPlacement="end" onClick={goReview}>Tiếp tục</Button></div>
              </Space>
            )}

            {step === 3 && verified && (
              <Space orientation="vertical" size="large" className="w-full">
                <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }} items={[
                  { key: 'type', label: 'Loại đăng ký', children: verified.kind === 'PO' ? 'PO' : 'Thi Công' },
                  { key: 'code', label: 'Mã', children: <Typography.Text code>{verified.orderCode}</Typography.Text> },
                  { key: 'location', label: 'Khu vực', children: `${verified.businessLocationName} (${verified.businessLocationCode})` },
                  { key: 'unit', label: 'Đơn vị', children: verified.unitDisplayName },
                  { key: 'date', label: 'Ngày giao', children: formatDate(form.deliveryDate) },
                  { key: 'goods', label: 'Loại hàng', children: reviewGoodsLabel },
                  { key: 'vehicle', label: 'Loại xe', children: form.vehicleType ? VEHICLE_LABEL[form.vehicleType] : 'Chưa chọn' },
                  { key: 'driver', label: 'Tài xế', children: form.driverName || '—' },
                  { key: 'phone', label: 'Số điện thoại', children: normalizeDriverPhoneInput(form.driverPhone) },
                  { key: 'plate', label: 'Biển số', children: <Typography.Text code>{normalizeVehiclePlateInput(form.vehiclePlate)}</Typography.Text> },
                  { key: 'vendor-code', label: 'Mã NCC', children: form.vendorCode || '—' },
                  { key: 'vendor', label: 'Tên NCC / Công ty', children: form.vendorName || '—' },
                ]} />
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between"><Button disabled={submitting} onClick={() => setStep(2)}>Sửa thông tin</Button><Button type="primary" loading={submitting} onClick={submitRegistration}>Hoàn tất đăng ký</Button></div>
              </Space>
            )}
          </Card>
        </Space>
      </div>

      <Modal
        open={scannerOpen}
        title="Quét mã"
        onCancel={() => { stopScanner(); setScannerOpen(false); }}
        footer={<Button icon={<UploadOutlined />} onClick={() => fileInputRef.current?.click()}>Chọn ảnh mã QR</Button>}
        destroyOnHidden
      >
        <Space orientation="vertical" size="middle" className="w-full">
          <Typography.Text type="secondary">{scannerStatus || 'Đang khởi động...'}</Typography.Text>
          <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-black sm:aspect-video"><video ref={videoRef} className="h-full w-full object-cover" muted playsInline autoPlay /><div className="pointer-events-none absolute inset-10 rounded-lg border-2 border-white/90" /></div>
          <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageCodeFile} />
        </Space>
      </Modal>

      <BusinessLocationSelectorModal
        open={locationModalOpen && registrationLocation.canSelect}
        title="Chọn địa điểm giao hàng"
        description="Vui lòng chọn địa điểm giao hàng trước khi hoàn tất đăng ký."
        locations={registrationLocation.locations}
        currentId={registrationLocation.businessLocationId}
        loading={registrationLocation.isLoading}
        error={registrationLocation.error}
        onSelect={registrationLocation.selectLocation}
        onClose={() => setLocationModalOpen(false)}
      />
    </main>
  );
}
