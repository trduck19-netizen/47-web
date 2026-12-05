/**
 * Universal Mall — Shared Legal Document Types & XSS-Safe Offline HTML Builder
 * Reused by Terms of Service (22 Articles), Seller Rules (8 Sections), and Privacy Policy (9 Sections).
 */

export type LegalLang = 'vi' | 'en';

export type LegalDocKey =
  | 'terms'
  | 'seller_rules'
  | 'privacy'
  | 'pricing'
  | 'payment'
  | 'delivery_refund'
  | 'complaint'
  | 'service_restrictions';

export interface LegalBrandVars {
  brandName: string;
  coreUnitName: string;
  hotline: string;
  supportEmail?: string;
  zaloUrl?: string;
  telegramUrl?: string;
  siteUrl: string;
  legalEntityName?: string;
  taxCode?: string;
  businessLicenseIssuer?: string;
  businessLicenseDate?: string;
  legalAddress?: string;
  legalRepresentative?: string;
}

export interface LegalCmsOverride {
  title?: string;
  content?: string;
  version?: string;
  effectiveDate?: string;
  lastUpdatedLabelVi?: string;
  lastUpdatedLabelEn?: string;
  legalEntityNameVi?: string;
  legalEntityNameEn?: string;
  legalEntityAddress?: string;
  legalEmail?: string;
  customNoticeVi?: string;
  customNoticeEn?: string;
  customAddendumVi?: string;
  customAddendumEn?: string;
  videoGuideUrl?: string;
}

export interface LegalClause {
  number: string;
  id: string;
  text: string;
}

export interface LegalArticle {
  index: number;
  code: string;
  id: string;
  title: string;
  summary: string;
  clauses: LegalClause[];
  highlightTag?: string;
}

export interface LegalFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface LegalDocumentBundle {
  version: string;
  effectiveDate: string;
  lastUpdatedLabel: string;
  pageTitle: string;
  intro: string;
  quickSummaryTitle: string;
  quickSummaryText: string;
  importantNotes: string[];
  articles: LegalArticle[];
  faqs: LegalFaqItem[];
  legalEntityName: string;
  taxCode?: string;
  legalEntityAddress: string;
  legalEmail: string;
  customNotice: string;
  customAddendum: string;
}

export interface RawLegalArticleSpec {
  index: number;
  id: string;
  highlightTagVi?: string;
  highlightTagEn?: string;
  titleVi: string;
  titleEn: string;
  summaryVi: string;
  summaryEn: string;
  clausesVi: string[];
  clausesEn: string[];
}

export interface RawLegalFaqSpec {
  id: string;
  qVi: string;
  qEn: string;
  aVi: string;
  aEn: string;
}

export function interpolateLegalTokens(template: string, vars: LegalBrandVars): string {
  return String(template || '')
    .replace(/\{brandName\}/g, vars.brandName || 'Pine Universal Mall')
    .replace(/\{coreUnitName\}/g, vars.coreUnitName || 'Core')
    .replace(/\{hotline\}/g, vars.hotline || '0386.767.888')
    .replace(/\{siteUrl\}/g, vars.siteUrl || 'https://universal-mall-shop.pages.dev');
}

export function escapeLegalHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a clean, self-contained, XSS-escaped offline printable HTML document
 * for any Universal Mall legal policy (Terms, Seller Rules, Privacy Policy).
 */
export function buildLegalOfflineHtml(
  lang: LegalLang,
  doc: LegalDocumentBundle,
  vars: LegalBrandVars,
  canonicalPathVi: string
): string {
  const isEn = lang === 'en';
  const normalizedPath = canonicalPathVi.startsWith('/') ? canonicalPathVi : `/${canonicalPathVi}`;
  const canonicalUrl = `${vars.siteUrl.replace(/\/$/, '')}${isEn ? `/en${normalizedPath}` : normalizedPath}`;

  const articlesHtml = doc.articles
    .map(
      (art) => `
      <section id="${escapeLegalHtml(art.id)}" style="margin-bottom:22px;page-break-inside:avoid;">
        <h2 style="font-size:16px;margin:0 0 6px;color:#0f172a;border-bottom:1px solid #e2e8f0;padding-bottom:4px;">
          ${escapeLegalHtml(art.code)}. ${escapeLegalHtml(art.title)}
        </h2>
        <p style="font-size:13px;color:#475569;margin:0 0 8px;font-style:italic;">${escapeLegalHtml(art.summary)}</p>
        <ol style="list-style:none;padding:0;margin:0;">
          ${art.clauses
            .map(
              (c) =>
                `<li style="margin-bottom:6px;font-size:13.5px;line-height:1.6;color:#1e293b;"><strong>${escapeLegalHtml(c.number)}</strong> ${escapeLegalHtml(c.text)}</li>`
            )
            .join('\n')}
        </ol>
      </section>`
    )
    .join('\n');

  const addendumHtml = doc.customAddendum
    ? `<section style="margin-top:24px;padding:14px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;">
        <h2 style="font-size:15px;margin:0 0 8px;color:#0f172a;">${isEn ? 'Supplementary Notice & Addendum' : 'Phụ lục & Quy định bổ sung'}</h2>
        <p style="white-space:pre-line;font-size:13.5px;line-height:1.6;margin:0;color:#1e293b;">${escapeLegalHtml(doc.customAddendum)}</p>
      </section>`
    : '';

  const resolvedEntityName = (vars.legalEntityName || doc.legalEntityName || vars.brandName).trim();
  const resolvedAddress = (vars.legalAddress || doc.legalEntityAddress || '').trim();
  const resolvedEmail = (vars.supportEmail || doc.legalEmail || '').trim();
  const resolvedTaxCode = (vars.taxCode || '').trim();
  const resolvedIssuer = (vars.businessLicenseIssuer || '').trim();
  const resolvedDate = (vars.businessLicenseDate || '').trim();
  const resolvedRep = (vars.legalRepresentative || '').trim();

  const taxMetaHtml = resolvedTaxCode
    ? `<br/>${isEn ? 'Tax ID / Business License' : 'Mã số thuế / Số ĐKKD'}: <strong>${escapeLegalHtml(resolvedTaxCode)}</strong>${
        resolvedDate ? ` (${isEn ? 'Issued' : 'Ngày cấp'}: ${escapeLegalHtml(resolvedDate)})` : ''
      }${resolvedIssuer ? ` — ${escapeLegalHtml(resolvedIssuer)}` : ''}`
    : '';
  const repMetaHtml = resolvedRep
    ? `<br/>${isEn ? 'Legal Representative' : 'Người đại diện pháp luật'}: ${escapeLegalHtml(resolvedRep)}`
    : '';

  return `<!DOCTYPE html>
<html lang="${isEn ? 'en' : 'vi'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeLegalHtml(doc.pageTitle)} (${escapeLegalHtml(doc.version)}) — ${escapeLegalHtml(vars.brandName)}</title>
  <style>
    body { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 820px; margin: 28px auto; padding: 0 20px; color: #0f172a; background: #fff; }
    header { border-bottom: 2px solid #ee4d2d; padding-bottom: 14px; margin-bottom: 20px; }
    .meta { font-size: 12.5px; color: #475569; margin-top: 6px; line-height: 1.55; }
    .summary { background: #fff7ed; border: 1px solid #fed7aa; border-radius: 8px; padding: 12px 14px; margin-bottom: 22px; font-size: 13.5px; line-height: 1.55; }
    @media print { body { margin: 0; padding: 10mm; } }
  </style>
</head>
<body>
  <header>
    <h1 style="margin:0;font-size:22px;color:#0f172a;">${escapeLegalHtml(doc.pageTitle)} — ${escapeLegalHtml(vars.brandName)}</h1>
    <div class="meta">
      ${isEn ? 'Version' : 'Phiên bản'}: <strong>${escapeLegalHtml(doc.version)}</strong> |
      ${isEn ? 'Effective Date' : 'Ngày hiệu lực'}: <strong>${escapeLegalHtml(doc.effectiveDate)}</strong> |
      ${isEn ? 'Last Updated' : 'Cập nhật lần cuối'}: ${escapeLegalHtml(doc.lastUpdatedLabel)}<br/>
      ${isEn ? 'Operator' : 'Đơn vị vận hành'}: <strong>${escapeLegalHtml(resolvedEntityName)}</strong>${resolvedAddress ? ` — ${escapeLegalHtml(resolvedAddress)}` : ''}${taxMetaHtml}${repMetaHtml}<br/>
      ${isEn ? 'Phone' : 'Điện thoại'}: ${escapeLegalHtml(vars.hotline)}${resolvedEmail ? ` | Email: ${escapeLegalHtml(resolvedEmail)}` : ''}<br/>
      URL: <a href="${escapeLegalHtml(canonicalUrl)}">${escapeLegalHtml(canonicalUrl)}</a>
    </div>
  </header>
  <div class="summary">
    <strong>${escapeLegalHtml(doc.quickSummaryTitle)}:</strong> ${escapeLegalHtml(doc.quickSummaryText)}
  </div>
  <main>
    ${articlesHtml}
    ${addendumHtml}
  </main>
  <footer style="margin-top:28px;border-top:1px solid #e2e8f0;padding-top:12px;font-size:12px;color:#64748b;">
    © ${new Date().getFullYear()} ${escapeLegalHtml(resolvedEntityName)} — ${isEn ? 'Phone' : 'SĐT'}: ${escapeLegalHtml(vars.hotline)}${resolvedEmail ? ` | Email: ${escapeLegalHtml(resolvedEmail)}` : ''}
  </footer>
</body>
</html>`;
}
