import { Alert, Button, Empty, Space } from 'antd';
import type { UnitDispatch } from '../lib/types';
import AllTabView from '../features/dashboard/components/AllTabView';
import CallModal from '../features/dashboard/components/CallModal';
import CancelReasonModal from '../features/dashboard/components/CancelReasonModal';
import DashboardAlerts from '../features/dashboard/components/DashboardAlerts';
import DashboardHeader from '../features/dashboard/components/DashboardHeader';
import DashboardTabs from '../features/dashboard/components/DashboardTabs';
import LoadingState from '../features/dashboard/components/LoadingState';
import UnitTabView from '../features/dashboard/components/UnitTabView';
import { useDashboard } from '../features/dashboard/hooks/useDashboard';
import { getDeliveryUnitConfig } from '../features/dashboard/utils';

export default function Dashboard() {
  const {
    receivingOnly,
    activeTab,
    setActiveTab,
    summary,
    dispatch,
    isLoading,
    summaryError, dispatchError, retrySummary, retryDispatch,
    callTarget,
    callPreSlot,
    callLoading,
    actionLoading,
    cancelTargetId,
    tabs,
    totalActive,
    invalidateAll,
    doCall,
    doAction,
    doRecall,
    openCallModal,
    closeCallModal,
    openCallBySuggestion,
    closeCancelModal,
  } = useDashboard();

  const activeUnitDispatch = activeTab && activeTab !== 'ALL' && dispatch
    ? dispatch[activeTab] as UnitDispatch | undefined
    : undefined;
  const unitConfigsByUnit = dispatch
    ? Object.fromEntries(
      Object.entries(dispatch).map(([unit, unitDispatch]) => [unit, (unitDispatch as UnitDispatch).unitConfig]),
    )
    : {};
  const callTargetUnitConfig = callTarget
    ? getDeliveryUnitConfig(callTarget, unitConfigsByUnit[callTarget.receivingUnit])
    : undefined;

  return (
    <div className="py-5 px-4">
      {!receivingOnly && callTarget && (
        <CallModal
          delivery={callTarget}
          preselectedSlotId={callPreSlot}
          unitConfig={callTargetUnitConfig}
          onClose={closeCallModal}
          onCall={doCall}
          loading={callLoading}
        />
      )}

      {cancelTargetId && (
        <CancelReasonModal
          onClose={closeCancelModal}
          onSubmit={(reason) => doAction(cancelTargetId, 'cancel', reason)}
          loading={actionLoading === cancelTargetId + 'cancel'}
        />
      )}

      <DashboardHeader />
      <Space orientation="vertical" style={{ width: '100%' }}>
        {summaryError && <Alert type="error" showIcon title="Không thể tải số liệu tổng quan" action={<Button onClick={() => retrySummary()}>Thử lại</Button>} />}
        {dispatchError && <Alert type="error" showIcon title="Không thể tải dữ liệu điều phối" action={<Button onClick={() => retryDispatch()}>Thử lại</Button>} />}
      </Space>
      <DashboardTabs
        tabs={tabs}
        activeTab={activeTab}
        dispatch={dispatch}
        totalActive={totalActive}
        onChange={setActiveTab}
      />
      <DashboardAlerts summary={summary} onExpireDone={receivingOnly ? undefined : invalidateAll} showOperationalAlerts={false} />

      {isLoading && <LoadingState />}

      {!isLoading && activeTab === 'ALL' && dispatch && (
        <AllTabView
          key={Object.values(dispatch)[0]?.unitConfig?.businessLocationId}
          dispatch={dispatch}
          summary={summary}
          onSuggestionAction={openCallBySuggestion}
          onCall={openCallModal}
          onAction={doAction}
          onRecall={doRecall}
          actionLoading={actionLoading}
        />
      )}

      {!isLoading && !dispatchError && dispatch && !activeTab && (
        <Empty description="Không có đơn vị được phân quyền" />
      )}

      {!isLoading && activeTab && activeTab !== 'ALL' && (
        <UnitTabView
          key={activeUnitDispatch?.unitConfig?.id ?? activeTab}
          receivingOnly={receivingOnly}
          unit={activeTab}
          unitDispatch={activeUnitDispatch}
          actionLoading={actionLoading}
          onSuggestionAction={openCallBySuggestion}
          onCall={openCallModal}
          onAction={doAction}
          onRecall={doRecall}
        />
      )}

    </div>
  );
}
