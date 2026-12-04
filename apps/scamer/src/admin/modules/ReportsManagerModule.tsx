import React from 'react';
import { ModerationQueueModule } from './ModerationQueueModule';

export const ReportsManagerModule: React.FC<{
  onToast: (title: string, msg?: string, type?: 'success' | 'error' | 'info') => void;
}> = ({ onToast }) => {
  return <ModerationQueueModule defaultStatus="" titleKey="admin.tabs.reports" onToast={onToast} />;
};
