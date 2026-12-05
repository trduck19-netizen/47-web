import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { UserProfile } from '../../types/game';
import { buildTermsDocument, buildTermsOfflineHtml } from '../../data/termsOfServiceData';
import { LegalDocumentShell } from './LegalDocumentShell';

export interface TermsOfServiceViewProps {
  currentUser?: UserProfile | null;
  onBackHome: () => void;
  onNavigateSellerRules?: () => void;
  onNavigatePrivacy: () => void;
  onNavigateSupport?: () => void;
  onOpenSupport: () => void;
  onOpenGuarantee?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const TermsOfServiceView: React.FC<TermsOfServiceViewProps> = ({
  currentUser,
  onBackHome,
  onNavigateSellerRules,
  onNavigatePrivacy,
  onNavigateSupport,
  onOpenSupport,
  onOpenGuarantee,
  onShowToast,
}) => {
  const { t } = useLanguage();

  return (
    <LegalDocumentShell
      docType="terms"
      canonicalPathVi="/dieu-khoan"
      downloadFilePrefix="terms-of-service"
      storageKey="wcg_terms_acceptance_v2"
      defaultOpenIds={['legal-section-1', 'san-pham-cam-ban']}
      buildDocument={buildTermsDocument}
      buildOfflineHtml={buildTermsOfflineHtml}
      breadcrumbCurrentLabel={t('termsPage.breadcrumbTitle')}
      heroIcon="terms"
      acceptanceTitleKey="termsPage.acceptanceTitle"
      acceptanceCheckboxKey="termsPage.acceptanceCheckboxLabel"
      acceptanceSubmitKey="termsPage.acceptanceSubmitBtn"
      articlesCountKey="termsPage.articlesCountBadge"
      currentUser={currentUser}
      onBackHome={onBackHome}
      onNavigateSellerRules={onNavigateSellerRules}
      onNavigatePrivacy={onNavigatePrivacy}
      onNavigateSupport={onNavigateSupport}
      onOpenSupport={onOpenSupport}
      onOpenGuarantee={onOpenGuarantee}
      onShowToast={onShowToast}
    />
  );
};

export default TermsOfServiceView;
