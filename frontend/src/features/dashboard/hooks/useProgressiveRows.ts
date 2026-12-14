import { useCallback, useRef, useState } from 'react';

const BATCH_SIZE = 40;

export function useProgressiveRows(total: number) {
  const [limit, setLimit] = useState(BATCH_SIZE);
  const scrollRef = useRef<HTMLDivElement>(null);
  const hasMore = limit < total;
  const loadMore = useCallback(() => setLimit(limit + BATCH_SIZE), [limit]);
  const reset = useCallback(() => {
    setLimit(BATCH_SIZE);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, []);
  return { scrollRef, limit, hasMore, loadMore, reset };
}
