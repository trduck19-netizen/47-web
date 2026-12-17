import React from 'react';
import { Building2, FileBadge2, Mail, MapPin, PhoneCall, UserCheck } from 'lucide-react';
import { useBrand } from '../../context/BrandContext';
import { useLanguage } from '../../context/LanguageContext';
import { shouldRenderMoitBadge } from '../../utils/brandRuntime';

export interface LegalEntityIdentityBlockProps {
  variant: 'footer' | 'policy-page';
  fallbackEntityName?: string;
  fallbackAddress?: string;
  fallbackEmail?: string;
}

/**
 * Business Registration SSOT Legal Entity Display Block.
 * Renders identical, character-for-character Company Name, Tax ID / Registration No.,
 * Registered Address, Phone, and Email across the website Footer AND every Policy / Support page,
 * matching the exact text copied into official regulatory filing portals.
 *
 * Official Regulatory Compliance Seal Guard:
 * NEVER renders any unofficial or lookalike compliance seal. Only renders an official seal
 * when `shouldRenderMoitBadge(brand)` passes all 3 fail-closed checks (approved status,
 * valid public HTTPS verification URL, and official non-SVG raster image).
 */
export const LegalEntityIdentityBlock: React.FC<LegalEntityIdentityBlockProps> = ({
  variant,
  fallbackEntityName,
  fallbackAddress,
  fallbackEmail,
}) => {
  const { brand } = useBrand();
  const { t } = useLanguage();

  const entityName = (brand.legalEntityName || fallbackEntityName || brand.brandName || '').trim();
  const taxCode = (brand.taxCode || '').trim();
  const licenseIssuer = (brand.businessLicenseIssuer || '').trim();
  const licenseDate = (brand.businessLicenseDate || '').trim();
  const address = (brand.legalAddress || fallbackAddress || '').trim();
  const representative = (brand.legalRepresentative || '').trim();
  const phone = (brand.supportHotline || '').trim();
  const email = (brand.supportEmail || fallbackEmail || '').trim();
  const showMoitBadge = shouldRenderMoitBadge(brand);

  const licenseMeta = [
    licenseDate ? `${t('legalIdentity.issuedDateLabel')}: ${licenseDate}` : '',
    licenseIssuer ? `${t('legalIdentity.issuedByLabel')}: ${licenseIssuer}` : '',
  ]
    .filter(Boolean)
    .join(' — ');

  if (variant === 'footer') {
    return (
      <div
        data-legal-entity-ssot="footer"
        className="flex flex-col md:flex-row md:items-center justify-between gap-4 text-[11px] text-slate-600 dark:text-slate-300"
      >
        <div className="space-y-1 min-w-0 flex-1">
          <div className="font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
            <Building2 className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" aria-hidden="true" />
            <span data-ssot-field="entityName">{entityName}</span>
            {taxCode && (
              <span className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                {' '}— {t('legalIdentity.taxCodeShort')}:{' '}
                <strong data-ssot-field="taxCode" className="text-slate-900 dark:text-white">
                  {taxCode}
                </strong>
              </span>
            )}
          </div>

          {licenseMeta && (
            <div data-ssot-field="licenseMeta" className="text-[10.5px] text-slate-500 dark:text-slate-400">
              {licenseMeta}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            {address && (
              <span className="inline-flex items-start gap-1">
                <MapPin className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {t('legalIdentity.addressLabel')}:{' '}
                  <strong data-ssot-field="address" className="font-semibold text-slate-700 dark:text-slate-200">
                    {address}
                  </strong>
                </span>
              </span>
            )}
            {representative && (
              <span className="inline-flex items-center gap-1">
                <UserCheck className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  {t('legalIdentity.representativeLabel')}:{' '}
                  <strong data-ssot-field="representative" className="font-semibold text-slate-700 dark:text-slate-200">
                    {representative}
                  </strong>
                </span>
              </span>
            )}
            {phone && (
              <span className="inline-flex items-center gap-1">
                <PhoneCall className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  {t('legalIdentity.phoneLabel')}:{' '}
                  <strong data-ssot-field="phone" className="font-semibold text-slate-700 dark:text-slate-200">
                    {phone}
                  </strong>
                </span>
              </span>
            )}
            {email && (
              <span className="inline-flex items-center gap-1">
                <Mail className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                <span>
                  {t('legalIdentity.emailLabel')}:{' '}
                  <strong data-ssot-field="email" className="font-semibold text-slate-700 dark:text-slate-200">
                    {email}
                  </strong>
                </span>
              </span>
            )}
          </div>
        </div>

        {showMoitBadge && (
          <a
            href={brand.moitVerificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-moit-official-badge="true"
            className="shrink-0 inline-flex items-center"
            aria-label={
              brand.moitStatus === 'REGISTERED'
                ? t('legalIdentity.moitRegisteredAlt')
                : t('legalIdentity.moitNotifiedAlt')
            }
          >
            <img
              src={brand.moitBadgeImageUrl}
              alt={
                brand.moitStatus === 'REGISTERED'
                  ? t('legalIdentity.moitRegisteredAlt')
                  : t('legalIdentity.moitNotifiedAlt')
              }
              loading="lazy"
              className="h-11 w-auto object-contain"
            />
          </a>
        )}
      </div>
    );
  }

  return (
    <section
      data-legal-entity-ssot="policy-page"
      className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-600 dark:text-slate-300 space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Building2 className="w-4 h-4 text-[#ee4d2d] shrink-0" aria-hidden="true" />
          <span>{t('termsPage.operatorSectionTitle')}</span>
        </div>
        {showMoitBadge && (
          <a
            href={brand.moitVerificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-moit-official-badge="true"
            className="shrink-0 inline-flex items-center"
          >
            <img
              src={brand.moitBadgeImageUrl}
              alt={
                brand.moitStatus === 'REGISTERED'
                  ? t('legalIdentity.moitRegisteredAlt')
                  : t('legalIdentity.moitNotifiedAlt')
              }
              loading="lazy"
              className="h-9 w-auto object-contain"
            />
          </a>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-1.5 text-[11.5px]">
        <div className="min-w-0 break-words">
          <span className="text-slate-500 dark:text-slate-400">{t('termsPage.operatorNameLabel')}: </span>
          <strong data-ssot-field="entityName" className="text-slate-900 dark:text-white">
            {entityName}
          </strong>
        </div>

        {taxCode && (
          <div className="min-w-0 break-words">
            <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
              <FileBadge2 className="w-3 h-3 text-slate-400" aria-hidden="true" />
              {t('legalIdentity.taxCodeLabel')}:{' '}
            </span>
            <strong data-ssot-field="taxCode" className="font-mono text-slate-900 dark:text-white">
              {taxCode}
            </strong>
          </div>
        )}

        {licenseMeta && (
          <div className="min-w-0 break-words sm:col-span-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span data-ssot-field="licenseMeta">{licenseMeta}</span>
          </div>
        )}

        {address && (
          <div className="min-w-0 break-words sm:col-span-2">
            <span className="text-slate-500 dark:text-slate-400">{t('termsPage.operatorAddressLabel')}: </span>
            <strong data-ssot-field="address" className="text-slate-900 dark:text-white">
              {address}
            </strong>
          </div>
        )}

        {representative && (
          <div className="min-w-0 break-words">
            <span className="text-slate-500 dark:text-slate-400">{t('legalIdentity.representativeLabel')}: </span>
            <strong data-ssot-field="representative" className="text-slate-900 dark:text-white">
              {representative}
            </strong>
          </div>
        )}

        {phone && (
          <div className="min-w-0 break-words">
            <span className="text-slate-500 dark:text-slate-400">{t('termsPage.hotlineLabel')}: </span>
            <strong data-ssot-field="phone" className="text-slate-900 dark:text-white">
              {phone}
            </strong>
          </div>
        )}

        {email && (
          <div className="min-w-0 break-words">
            <span className="text-slate-500 dark:text-slate-400">{t('termsPage.emailLabel')}: </span>
            <strong data-ssot-field="email" className="text-slate-900 dark:text-white">
              {email}
            </strong>
          </div>
        )}
      </div>
    </section>
  );
};
