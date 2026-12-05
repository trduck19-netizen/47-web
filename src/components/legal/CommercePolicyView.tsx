import React, { useCallback } from 'react';
import { useLanguage } from '../../context/LanguageContext';
import type { UserProfile } from '../../types/game';
import {
  buildCommercePolicyDocument,
  buildCommercePolicyOfflineHtml,
  COMMERCE_POLICIES_CATALOG,
  type CommercePolicyType,
} from '../../data/commercePoliciesData';
import type { LegalBrandVars, LegalCmsOverride, LegalDocumentBundle, LegalLang } from '../../data/legalTypes';
import { LegalDocumentShell } from './LegalDocumentShell';

export interface CommercePolicyViewProps {
  policyType: CommercePolicyType;
  currentUser?: UserProfile | null;
  onBackHome: () => void;
  onNavigateTerms: () => void;
  onNavigateSellerRules: () => void;
  onNavigatePrivacy: () => void;
  onNavigateSupport: () => void;
  onNavigatePolicy?: (type: CommercePolicyType) => void;
  onOpenSupport: () => void;
  onOpenGuarantee?: () => void;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const BREADCRUMB_KEY_MAP: Record<CommercePolicyType, string> = {
  pricing: 'commercePolicies.pricingBreadcrumb',
  payment: 'commercePolicies.paymentBreadcrumb',
  delivery_refund: 'commercePolicies.deliveryRefundBreadcrumb',
  complaint: 'commercePolicies.complaintBreadcrumb',
  service_restrictions: 'commercePolicies.restrictionsBreadcrumb',
};

const CommercePolicyView: React.FC<CommercePolicyViewProps> = ({
  policyType,
  currentUser,
  onBackHome,
  onNavigateTerms,
  onNavigateSellerRules,
  onNavigatePrivacy,
  onNavigateSupport,
  onNavigatePolicy,
  onOpenSupport,
  onOpenGuarantee,
  onShowToast,
}) => {
  const { t } = useLanguage();
  const meta = COMMERCE_POLICIES_CATALOG[policyType];

  const buildDoc = useCallback(
    (lang: LegalLang, vars: LegalBrandVars, cms?: LegalCmsOverride | null) =>
      buildCommercePolicyDocument(policyType, lang, vars, cms),
    [policyType]
  );

  const buildOffline = useCallback(
    (lang: LegalLang, doc: LegalDocumentBundle, vars: LegalBrandVars) =>
      buildCommercePolicyOfflineHtml(policyType, lang, doc, vars),
    [policyType]
  );

  return (
    <LegalDocumentShell
      key={policyType}
      docType={policyType}
      canonicalPathVi={meta.canonicalPathVi}
      downloadFilePrefix={meta.downloadPrefix}
      storageKey={meta.storageKey}
      defaultOpenIds={[meta.articles[0]?.id || '', meta.articles[1]?.id || ''].filter(Boolean)}
      buildDocument={buildDoc}
      buildOfflineHtml={buildOffline}
      breadcrumbCurrentLabel={t(BREADCRUMB_KEY_MAP[policyType])}
      heroIcon={policyType === 'service_restrictions' ? 'rules' : 'terms'}
      acceptanceTitleKey="commercePolicies.acceptanceTitle"
      acceptanceCheckboxKey="commercePolicies.acceptanceCheckboxLabel"
      acceptanceSubmitKey="commercePolicies.acceptanceSubmitBtn"
      articlesCountKey="commercePolicies.sectionsCountBadge"
      currentUser={currentUser}
      onBackHome={onBackHome}
      onNavigateTerms={onNavigateTerms}
      onNavigateSellerRules={onNavigateSellerRules}
      onNavigatePrivacy={onNavigatePrivacy}
      onNavigateSupport={onNavigateSupport}
      onNavigatePolicy={onNavigatePolicy}
      onOpenSupport={onOpenSupport}
      onOpenGuarantee={onOpenGuarantee}
      onShowToast={onShowToast}
    />
  );
};

export default CommercePolicyView;
