import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { UserProfile } from '../../types/game';
import {
  buildPrivacyPolicyDocument,
  buildPrivacyPolicyOfflineHtml,
} from '../../data/privacyPolicyData';
import { LegalDocumentShell } from './LegalDocumentShell';

export interface PrivacyPolicyViewProps {
  currentUser?: UserProfile | null;
  onBackHome: () => void;
  onNavigateTerms: () => void;
  onNavigateSellerRules?: () => void;
  onNavigateSupport?: () => void;
  onOpenSupport: () => void;
  onOpenGuarantee?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const PrivacyPolicyView: React.FC<PrivacyPolicyViewProps> = ({
  currentUser,
  onBackHome,
  onNavigateTerms,
  onNavigateSellerRules,
  onNavigateSupport,
  onOpenSupport,
  onOpenGuarantee,
  onShowToast,
}) => {
  const { t } = useLanguage();

  return (
    <LegalDocumentShell
      docType="privacy"
      canonicalPathVi="/bao-mat"
      downloadFilePrefix="privacy-policy"
      storageKey="wcg_legal_acceptance_privacy_v2"
      defaultOpenIds={['privacy-section-1', 'privacy-section-4']}
      buildDocument={buildPrivacyPolicyDocument}
      buildOfflineHtml={buildPrivacyPolicyOfflineHtml}
      breadcrumbCurrentLabel={t('privacyPage.breadcrumbTitle')}
      heroIcon="privacy"
      acceptanceTitleKey="privacyPage.acceptanceTitle"
      acceptanceCheckboxKey="privacyPage.acceptanceCheckboxLabel"
      acceptanceSubmitKey="privacyPage.acceptanceSubmitBtn"
      articlesCountKey="privacyPage.sectionsCountBadge"
      currentUser={currentUser}
      onBackHome={onBackHome}
      onNavigateTerms={onNavigateTerms}
      onNavigateSellerRules={onNavigateSellerRules}
      onNavigateSupport={onNavigateSupport}
      onOpenSupport={onOpenSupport}
      onOpenGuarantee={onOpenGuarantee}
      onShowToast={onShowToast}
    />
  );
};

export default PrivacyPolicyView;
