import React from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { UserProfile } from '../../types/game';
import {
  buildSellerRulesDocument,
  buildSellerRulesOfflineHtml,
} from '../../data/sellerRulesData';
import type { CommercePolicyType } from '../../data/commercePoliciesData';
import { LegalDocumentShell } from './LegalDocumentShell';

export interface SellerRulesViewProps {
  currentUser?: UserProfile | null;
  onBackHome: () => void;
  onNavigateTerms: () => void;
  onNavigatePrivacy: () => void;
  onNavigateSupport?: () => void;
  onNavigatePolicy?: (type: CommercePolicyType) => void;
  onOpenSupport: () => void;
  onOpenGuarantee?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const SellerRulesView: React.FC<SellerRulesViewProps> = ({
  currentUser,
  onBackHome,
  onNavigateTerms,
  onNavigatePrivacy,
  onNavigateSupport,
  onNavigatePolicy,
  onOpenSupport,
  onOpenGuarantee,
  onShowToast,
}) => {
  const { t } = useLanguage();

  return (
    <LegalDocumentShell
      docType="seller_rules"
      canonicalPathVi="/quy-dinh-nguoi-ban"
      downloadFilePrefix="seller-rules"
      storageKey="wcg_legal_acceptance_seller_rules_v2"
      defaultOpenIds={['rules-section-1', 'rules-section-2']}
      buildDocument={buildSellerRulesDocument}
      buildOfflineHtml={buildSellerRulesOfflineHtml}
      breadcrumbCurrentLabel={t('sellerRulesPage.breadcrumbTitle')}
      heroIcon="rules"
      acceptanceTitleKey="sellerRulesPage.acceptanceTitle"
      acceptanceCheckboxKey="sellerRulesPage.acceptanceCheckboxLabel"
      acceptanceSubmitKey="sellerRulesPage.acceptanceSubmitBtn"
      articlesCountKey="sellerRulesPage.sectionsCountBadge"
      currentUser={currentUser}
      onBackHome={onBackHome}
      onNavigateTerms={onNavigateTerms}
      onNavigatePrivacy={onNavigatePrivacy}
      onNavigateSupport={onNavigateSupport}
      onNavigatePolicy={onNavigatePolicy}
      onOpenSupport={onOpenSupport}
      onOpenGuarantee={onOpenGuarantee}
      onShowToast={onShowToast}
    />
  );
};

export default SellerRulesView;
