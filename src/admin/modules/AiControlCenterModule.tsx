import React, { useEffect, useState } from 'react';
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

export function resolveAiCenterTabFromHash(rawHash?: string): AiControlCenterTab {
  const hash =
    typeof rawHash === 'string'
      ? rawHash
      : typeof window !== 'undefined'
        ? String(window.location.hash || '')
        : '';
  try {
    const qIdx = hash.indexOf('?');
    if (qIdx >= 0) {
      const params = new URLSearchParams(hash.slice(qIdx + 1));
      const tabParam = (params.get('tab') || '').toLowerCase();
      if (tabParam === 'knowledge' || tabParam === 'rag') return 'knowledge';
      if (tabParam === 'config' || tabParam === 'router' || tabParam === 'cache') return 'config';
      if (tabParam === 'traces' || tabParam === 'logs') return 'traces';
    }
    const base = hash.replace(/^#\/?/, '').split('?')[0].split('/')[0].toLowerCase();
    if (base === 'ai-rag') return 'knowledge';
  } catch {
    // Ignore malformed hash query
  }
  return 'traces';
}

const NOOP_CLOSE = () => {};

export const AiControlCenterModule: React.FC = () => {
  const [defaultTab, setDefaultTab] = useState<AiControlCenterTab>(() => resolveAiCenterTabFromHash());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      setDefaultTab(resolveAiCenterTabFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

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
