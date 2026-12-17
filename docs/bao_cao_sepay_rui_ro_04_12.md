# Bao cao sua luong SePay va kiem tra rui ro mua hang

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

Ngay 04/12/2026. Commit sua SePay va rui ro `178253c84df6ca163eeeb39e1bbd2834cf982888`. Ban chay Pages `0b8b512b3863c2e8a2a6254c91bd0c4d11871b5a`.

## Nguyen nhan va cach sua

- Don SePay da nhan du tien co the giu trang thai cho thanh toan neu chua giai ma duoc ma giao hang. Ban sua ghi nhan don da thanh toan, giu ma bao luu va chan het han hoac hoan tat truoc khi giao ma.
- Hai thong bao SePay dong thoi co the cung vuot qua buoc kiem tra giao dich trung. Ban sua dung mot giao dich D1 de ghi bien nhan, cap nhat don, kho va thong ke.
- Yeu cau kiem tra rui ro that bai co the mo lai nut mua. Ban sua khoa thao tac mua trong luc cho hoac loi va hien thi nut thu lai bang Viet/Anh.

## Tep chinh

- Xu ly SePay, giao ma thu cong va doi soat: `functions/services/seller_sepay_service.ts`, `functions/api/seller/sepay/transactions.ts`, `functions/api/seller-orders/multi/[id]/verify-sepay.ts`.
- Bao ve don cho giao: `functions/services/d1_service.ts`, `functions/services/escrow_service.ts`.
- Kiem tra rui ro: `functions/services/scam_risk_service.ts`, `src/hooks/useShopRiskCheck.ts`, ba man hinh mua hang, `ShopRiskBanner.tsx` va hai tu dien.

## Kiem thu va bang chung

- Kiem thu tu dong qua cac khau thanh toan, webhook dong thoi, chan xac nhan truoc khi giao, gio hang, phan quyen rui ro va song ngu. Lan chay tong hop dung o bai tich hop do gioi han quyen ghi thu muc Wrangler. Hai bai tich hop chay lai tren D1 cuc bo deu dat. [Bo kiem thu tong hop](https://raw.githubusercontent.com/trduck19-netizen/47-web/178253c84df6ca163eeeb39e1bbd2834cf982888/docs/test_sepay_risk_04_12.log) · [Kiem thu tich hop chay lai](https://raw.githubusercontent.com/trduck19-netizen/47-web/178253c84df6ca163eeeb39e1bbd2834cf982888/docs/test_sepay_e2e_04_12.log)
- Kiem tra hoi quy lien shop, voucher, chuoi giao dien va bi mat trong ma da dat. [Log hoi quy](https://raw.githubusercontent.com/trduck19-netizen/47-web/178253c84df6ca163eeeb39e1bbd2834cf982888/docs/test_sepay_regression_04_12.log)
- TypeScript trang chu dat. Kiem tra toan du an tra ma 2, voi so loi theo tung tep khop ban truoc. [Log TypeScript](https://raw.githubusercontent.com/trduck19-netizen/47-web/178253c84df6ca163eeeb39e1bbd2834cf982888/docs/tsc_full_check.log) · [Ban doi chieu](https://raw.githubusercontent.com/trduck19-netizen/47-web/8487e94ba85969f7f97090ab7e00ba4577222fe9/docs/tsc_check_fixes.log)
- Kiem thu bo sung xac nhan Wrangler van chan ma thoat loi, xu ly duoc dong tien do khi nhap tep va yeu cau JSON hop le cho cac truy van schema. [Kiem tra dau ra Wrangler](https://raw.githubusercontent.com/trduck19-netizen/47-web/0b8b512b3863c2e8a2a6254c91bd0c4d11871b5a/docs/test_d1_file_output_04_12.log) · [Tich hop D1 cuc bo](https://raw.githubusercontent.com/trduck19-netizen/47-web/0b8b512b3863c2e8a2a6254c91bd0c4d11871b5a/docs/test_d1_deploy_gate_04_12.log)

## Trien khai production

- Lan dau Wrangler bi tu choi quyen D1. Sau khi chu tai khoan duyet phien dang nhap Wrangler, D1 doc duoc. Wrangler sau do in dong tien do truoc JSON vao lan chay tep SQL, gay loi phan tich dau ra. Sua `scripts/verify-and-apply-d1-migrations.mjs` de dung ma thoat cho lan chay tep, voi truy van kiem tra schema rieng van yeu cau JSON. [Log lan dau](https://raw.githubusercontent.com/trduck19-netizen/47-web/41fdae8ee72673e87cfec488697364e95b8a032b/docs/deploy_sepay_risk_04_12.log)
- Build, doi chieu phien ban schema D1 va trien khai hai du an Pages thanh cong. [Build](https://raw.githubusercontent.com/trduck19-netizen/47-web/0cbb6c1f396152d11a6a76b3e1580b3c227642df/docs/build_success.log) · [Kiem tra D1](https://raw.githubusercontent.com/trduck19-netizen/47-web/0cbb6c1f396152d11a6a76b3e1580b3c227642df/docs/d1_migration_verify.log) · [Log trien khai](https://raw.githubusercontent.com/trduck19-netizen/47-web/0cbb6c1f396152d11a6a76b3e1580b3c227642df/docs/deploy_sepay_risk_live_04_12.log)
- Web khach o `/` va `/en/`, cung web quan tri deu tra `X-Build-Id: 0b8b512`. API cong khai tra `HTTP 200` va dung gian hang duoc chon tu du lieu that. HTML ban dau cua `/en/` co `lang=vi`. Sau khi tai, trang tieng Anh co `lang=en` va hien thi cac nhan tieng Anh da doi chieu. Pham vi production la kiem tra chi doc, chua chay giao dich SePay that. [Web khach](https://universal-mall-shop.pages.dev/) · [Web quan tri](https://admin-universal-mall.pages.dev/) · [Log production](https://raw.githubusercontent.com/trduck19-netizen/47-web/0cbb6c1f396152d11a6a76b3e1580b3c227642df/docs/verify_live_sepay_release_04_12.log)

## Khoi phuc

Dao ban sua trong Git bang `git revert 178253c84df6ca163eeeb39e1bbd2834cf982888` neu can. Neu can khoi phuc production, co the xu ly bang cach dua tung du an Pages ve lan trien khai production `8487e94`. [Huong dan khoi phuc Cloudflare Pages](https://developers.cloudflare.com/pages/configuration/rollbacks/)
