import type { FormEvent } from 'react';
import { Button, Input } from 'antd';

interface Props {
  input: string;
  loading: boolean;
  onInputChange: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}

export default function CheckInForm({ input, loading, onInputChange, onSubmit }: Props) {
  return (
    <form onSubmit={onSubmit}>
      <label htmlFor="check-in-lookup" className="mb-3 block text-lg font-semibold">Nhập biển số xe hoặc mã đăng ký</label>
      <div className="flex flex-wrap gap-3">
        <Input id="check-in-lookup" className="min-w-0 flex-1" size="large" value={input}
          onChange={event => onInputChange(event.target.value)} placeholder="VD: 51C-123.45 hoặc PVTABCD261026001"
          autoComplete="off" spellCheck={false} required autoFocus readOnly={loading} />
        <Button type="primary" htmlType="submit" size="large" loading={loading} disabled={!input.trim()}>Check-in</Button>
      </div>
    </form>
  );
}
