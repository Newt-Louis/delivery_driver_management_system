import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { checkPriorityVendor, getPriorityVendorSuggestions } from '../api';
import type { FormState } from '../types';

export function useManualVendorLookup(form: FormState, step: number, completed: boolean) {
  const { businessLocationId, unitConfigId, receivingUnit } = form;
  const code = form.vendorCode.trim();
  const [debouncedCode, setDebouncedCode] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedCode(code), 300);
    return () => window.clearTimeout(timer);
  }, [code]);

  const ready = !completed && Boolean(code && businessLocationId && unitConfigId && receivingUnit) && code === debouncedCode;
  const scope = { businessLocationId, unitConfigId };
  const match = useQuery({
    queryKey: ['manual-vendor-check', businessLocationId, unitConfigId, receivingUnit, debouncedCode],
    queryFn: () => checkPriorityVendor(debouncedCode, receivingUnit, scope),
    enabled: ready && (step === 2 || step === 4),
    retry: false,
  });
  const suggestions = useQuery({
    queryKey: ['manual-vendor-suggestions', businessLocationId, unitConfigId, debouncedCode],
    queryFn: () => getPriorityVendorSuggestions(debouncedCode, scope),
    enabled: ready && step === 2 && code.length >= 2,
    retry: false,
  });

  const isPriorityVendor = ready && match.data?.isPriorityVendor === true;
  const feedback = !code ? undefined
    : !ready || match.isPending ? 'Đang đối chiếu mã nhà cung cấp…'
    : match.isError ? 'Chưa thể đối chiếu mã. Hệ thống sẽ kiểm tra khi đăng ký.'
    : isPriorityVendor ? 'Mã khớp danh sách NCC ưu tiên của đơn vị.'
    : 'Mã chưa khớp danh sách NCC ưu tiên của đơn vị.';
  return { isPriorityVendor, feedback, suggestions: ready && step === 2 ? suggestions.data ?? [] : [] };
}
