import type { ReactNode, RefObject } from 'react';
import { Button, Flex } from 'antd';

interface Props {
  label: string;
  scrollRef: RefObject<HTMLDivElement>;
  hasMore: boolean;
  onLoadMore: () => void;
  children: ReactNode;
}

export function ScrollableRows({ label, scrollRef, hasMore, onLoadMore, children }: Props) {
  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={label}
      tabIndex={0}
      className="max-h-[min(65dvh,80rem)] overflow-y-auto overscroll-y-contain"
      onScroll={({ currentTarget: pane }) => {
        if (hasMore && pane.scrollTop > 0 && pane.scrollHeight - pane.scrollTop - pane.clientHeight <= 100) {
          onLoadMore();
        }
      }}
    >
      {children}
      {hasMore && <Flex justify="center" className="py-3">
        <Button onClick={onLoadMore}>Xem thêm 40 dòng</Button>
      </Flex>}
    </div>
  );
}
