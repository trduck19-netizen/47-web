import React, { useMemo } from 'react';
import { AiTraceLogsModal, type AiControlCenterTab } from '../components/AiTraceLogsModal';

function getAiCenterAdminHeaders(): Record<string, string> {
  let token = '';
  let syncKey = '';
  try {
    token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
  } catch {
    // Ignore storage restriction errors in sandboxed frames
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (syncKey) headers['X-Admin-Key'] = syncKey;
  return headers;
}

function resolveInitialTabFromHash(): AiControlCenterTab {
  if (typeof window === 'undefined') return 'traces';
  try {
    const hash = String(window.location.hash || '');
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const params = new URLSearchParams(hash.slice(qIdx + 1));
      const tabParam = (params.get('tab') || '').toLowerCase();
      if (tabParam === 'knowledge' || tabParam === 'rag') return 'knowledge';
      if (tabParam === 'config' || tabParam === 'router' || tabParam === 'cache') return 'config';
      if (tabParam === 'traces' || tabParam === 'logs') return 'traces';
    }
    const lowerHash = hash.toLowerCase();
    if (lowerHash.includes('/ai-rag')) return 'knowledge';
  } catch {
    // Ignore malformed hash query
  }
  return 'traces';
}

const NOOP_CLOSE = () => {};

export const AiControlCenterModule: React.FC = () => {
  const defaultTab = useMemo<AiControlCenterTab>(() => resolveInitialTabFromHash(), []);
  return (
    <div className="w-full max-w-full overflow-x-hidden">
      <AiTraceLogsModal
        isOpen={true}
        onClose={NOOP_CLOSE}
        mode="page"
        defaultModule="ALL"
        defaultTab={defaultTab}
        getAdminHeaders={getAiCenterAdminHeaders}
      />
    </div>
  );
};
