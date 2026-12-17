# 47-web | Ban sua vong 2 cho he thong canh bao rui ro

> **Archival Note (PLAN-01):** Historical Vietnamese release report normalized to ASCII-safe text for repository English-first compliance while preserving all commit SHAs, metrics, audit citations, severity breakdowns, and log references verbatim. Original accented text is preserved in Git history (see commit `de267803`).

## Thay doi

| Muc | Cach sua |
| --- | --- |
| Dat lai mat khau | Endpoint nham theo ID thanh vien va chi xac nhan khi D1 ghi duoc. Dong bo ho so giu nguyen hash, salt va phien da co. Module Canh bao lua dao hien thi ma doi chieu cua hostname hien tai qua API quan tri co xac thuc va khong luu cache. |
| Duyet noi dung san pham | Tach dung dinh danh tai khoan va dien thoai theo ngu canh, khong noi chu so qua dong. Bao cao trung dang hieu luc dua san pham vao REJECTED; neu buoc ra soat khong kha dung thi yeu cau thu lai thay vi coi noi dung la sach. |
| Gio hang va mua ngay | Tra shop theo catalog khi mo lai gio, tai lai sau khi lay focus hoac khi may chu tu choi. Mon BLOCKED bi loai khoi tong va don, phan hop le van co the thanh toan. An phan chon thanh toan trong Buy Now khi BLOCKED. |
| CAUTION/HIGH va alias | Cap nhat noi dung canh bao VI/EN theo yeu cau; them alias MB chinh xac, khong dung so khop mo ho. |
| Mo khoa gian hang | Ghi trang thai ACTIVE/TRIAL khi tam khoa va khoi phuc dung khi mo. Voi ban ghi cu khong co du lieu trang thai goc, yeu cau admin chon trang thai da xac minh. Khong doi chinh sach HARD_BLOCK. |

Ma thay doi tap trung o cac endpoint admin members/sellers/scam-risk, seller products, marketplace shop-risk, cac service tuong ung, giao dien gio/mua ngay/quan tri, va migration `0072_seller_suspension_prior_status`.

## Bang chung

- [Kiem thu reset → login tren SQLite](test_admin_reset_password.log) va [trinh duyet VI/EN](test_cart_risk_round2_browser.log) va [log toan bo bo test](test_scam_risk_round2_full.log).
- [Anh Chromium tren du lieu tong hop](visual_evidence/scam_risk_round2_04_12_fixture/), khong phai anh live.
- [Doi chieu TypeScript](tsc_full_check.log) va [xac minh migration cuc bo](d1_migration_round2_local.log). 0072 la migration bo sung, phai duoc xac minh truoc khi deploy hai du an Pages.
- Hai anh lich su `06_admin_kpi_breakdown.webp` va `08_admin_config_formula_20_40_20.webp` giong nhau tung byte theo SHA-256. Khong dung mot anh tong hop de thay the anh production lich su.

## Phan can xac minh tren moi truong production

Chua dung du lieu live de dat lai mat khau, dang san pham hoac tao don. Hai du an cung tro mot D1 khong chung minh cac ban dang chay dung cung pepper. Can doc ma doi chieu tren tung hostname trong phien admin, sau do xac minh reset → login dung mot lan bang tai khoan thu duoc chi dinh. Khong xoa tuong thich legacy khi van con nguoi dung phu thuoc. Khong hua du lieu thu da duoc don va khong thuc thi lenh DELETE.

Sau deploy, chay `node scripts/verify-pages-release.mjs <git-commit>` de kiem `X-Build-Id` tren web khach VI/EN va web quan tri. Khong coi preview hay build cuc bo la deploy production. Khi can quay lai, khoi phuc hai ban Pages production truoc do va tao commit revert thay vi ghi de lich su; migration 0072 mang tinh bo sung.
