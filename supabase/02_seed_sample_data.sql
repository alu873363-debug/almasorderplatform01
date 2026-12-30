-- ============================================================================
-- ALMAS Order Portal — Phase 1: Sample Seed Data (92-Product Catalog)
-- Generated verbatim from src/data/seedData.ts
-- Safe to run multiple times (uses ON CONFLICT).
-- Note: User accounts are created via Supabase Auth (see PHASE_1_SETUP_GUIDE.md).
-- ============================================================================

-- 1. Default App Settings (no plaintext admin PIN stored in DB)
insert into public.app_settings (id, company_name, currency, low_stock_threshold)
values (1, 'ALMAS', 'AED', 15)
on conflict (id) do update set
  company_name = excluded.company_name,
  currency = excluded.currency,
  low_stock_threshold = excluded.low_stock_threshold;

-- 2. Full 92-Product Sample Catalog
insert into public.products (id, category, name, unit, price, stock, status)
values
  ('1001', 'CAP', 'BOUFFANT CAP ( MAGIC / 120 PCS)', 'BOX', 0, 5, 'Active'),
  ('1002', 'CARRY BAGS', '3 STAR BIO CARRY 10*14 (30KG/BAG)', 'BOX', 0, 30, 'Active'),
  ('1003', 'CARRY BAGS', '3 STAR BIO CARRY 13*16 (30KG/BAG)', 'BOX', 0, 30, 'Active'),
  ('1004', 'CARRY BAGS', '3 STAR CARRY 16*20 (30KG/BAG)', 'BOX', 0, 30, 'Active'),
  ('1005', 'CARRY BAGS', 'DOCOMO MW 10*14 (30KG)', 'KGS', 0, 1350, 'Active'),
  ('1006', 'CARRY BAGS', 'DOCOMO MW 13*16 (30KG)', 'KGS', 0, 2310, 'Active'),
  ('1007', 'CARRY BAGS', 'DOCOMO MW 16*20 (30 KG)', 'KGS', 0, 1440, 'Active'),
  ('1008', 'CARRY BAGS', 'MY IDEA MW 10*14 (25KG)', 'KGS', 0, 1250, 'Active'),
  ('1009', 'CARRY BAGS', 'MY IDEA MW 13*16 (25KG)', 'KGS', 0, 2500, 'Active'),
  ('1010', 'CARRY BAGS', 'MY IDEA MW 16*20 (25KG)', 'KGS', 0, 2500, 'Active'),
  ('1011', 'CARRY BAGS', 'NK CARRY COLOUR 200gm', 'PKT', 0, 125, 'Active'),
  ('1012', 'CARRY BAGS', 'SAGAR C 10*14 (25KG)', 'KGS', 0, 975, 'Active'),
  ('1013', 'CARRY BAGS', 'SAGAR C 13*16 (25KG)', 'KGS', 0, 875, 'Active'),
  ('1014', 'CARRY BAGS', 'SAGAR C 16*20 (25KG)', 'KGS', 0, 650, 'Active'),
  ('1015', 'CARRY BAGS', 'SAGAR COLOUR NK (25KG)', 'KGS', 0, 225, 'Active'),
  ('1016', 'CARRY BAGS', 'SAGAR MW 10*14 (30KG)', 'KGS', 0, 600, 'Active'),
  ('1017', 'CARRY BAGS', 'SAGAR MW 13*16 (30 KG)', 'KGS', 0, 1200, 'Active'),
  ('1018', 'CARRY BAGS', 'SAGAR MW 16*20 (30KG)', 'KGS', 0, 750, 'Active'),
  ('1019', 'CLING FILM', 'PVC CLING FILM 600MTR (9 NOX/BOX)', 'BOX', 0, 20, 'Active'),
  ('1020', 'DONA', 'PACK FISHER 4*4 BIO TRAY', 'BOX', 0, 36, 'Active'),
  ('1021', 'FOIL COVER', '10*12 FOIL COVER MAGIC', 'KGS', 0, 488.24, 'Active'),
  ('1022', 'FOIL COVER', '10*14 FOIL COVER MAGIC', 'KGS', 0, 276.65, 'Active'),
  ('1023', 'FOIL COVER', '6*8 FOIL COVER MAGIC', 'KGS', 0, 430.24, 'Active'),
  ('1024', 'FOIL COVER', '7*9 FOIL COVER MAGIC', 'KGS', 0, 456.53, 'Active'),
  ('1025', 'FOIL COVER', '8*10 FOIL COVER MAGIC', 'KGS', 0, 1526.13, 'Active'),
  ('1026', 'FOIL COVER', '9*12 FOIL COVER MAGIC', 'KGS', 0, 472.49, 'Active'),
  ('1027', 'FOIL TRAY', 'FOIL TRAY 250 ML ( ALU SHIELD )', 'BOX', 0, 40, 'Active'),
  ('1028', 'FOIL TRAY', 'FOIL TRAY 450 ML ( ALU SAFE )', 'BOX', 0, 40, 'Active'),
  ('1029', 'FOIL TRAY', 'FOIL TRAY 750 ML ( ALU SHIELD )', 'BOX', 0, 170, 'Active'),
  ('1030', 'GLOVES', 'PREMIUM GLOVES (MAGIC / 300 Packet)', 'BOX', 0, 10, 'Active'),
  ('1031', 'GROCERY BAG', 'H M MONEY GOLD', 'KGS', 0, 3750, 'Active'),
  ('1032', 'GROCERY BAG', 'ROYAL DIOMAND SILKY (30 KG/BAG)', 'BOX', 0, 100, 'Active'),
  ('1033', 'PAPER CUP', 'PAPER CUP BIO 150 ML (80/PKT)', 'BOX', 0, 8, 'Active'),
  ('1034', 'PAPER CUP', 'PAPER CUP BIO 65 ML (140/PKT)', 'BOX', 0, 15, 'Active'),
  ('1035', 'PAPER CUP', 'PAPER CUP NESCAFE 150 ML (80/PKT)', 'BOX', 0, 30, 'Active'),
  ('1036', 'PAPER CUP', 'PAPER CUP PLAIN 150 ML (80/PKT)', 'BOX', 0, 5, 'Active'),
  ('1037', 'PAPER CUP', 'PAPER CUP PLAIN 210 ML (70/PKT)', 'BOX', 0, 5, 'Active'),
  ('1038', 'PAPER CUP', 'PAPER CUP PRINT 150 ML (80/PKT)', 'BOX', 0, 126, 'Active'),
  ('1039', 'PAPER CUP', 'PAPER CUP PRINT 210 ML (70/PKT)', 'BOX', 0, 90, 'Active'),
  ('1040', 'PAPER CUP', 'PAPER CUP PRINT 65 ML (140/PKT)', 'BOX', 0, 20, 'Active'),
  ('1041', 'PAPER LEAF', 'PAPER LEAF HIMASAGAR (1000/BAG)', 'BOX', 0, 60, 'Active'),
  ('1042', 'PAPER LEAF', 'PAPER LEAF LION BIG (1000/BAG)', 'BOX', 0, 250, 'Active'),
  ('1043', 'PAPER LEAF', 'PAPER LEAF LION SMALL (1000/BAG)', 'BOX', 0, 300, 'Active'),
  ('1044', 'PAPER LID', 'NK LID (250 PKT)', 'PKT', 0, 855, 'Active'),
  ('1045', 'PAPER LID', 'NK LID (450 PKT)', 'PKT', 0, 579, 'Active'),
  ('1046', 'PAPER LID', 'NK LID 750 PKT', 'PKT', 0, 450, 'Active'),
  ('1047', 'PAPER PLATE', 'AM PLATE "6" INCH', 'BOX', 0, 6, 'Active'),
  ('1048', 'PAPER PLATE', 'AM PLATE 9*10', 'BOX', 0, 40, 'Active'),
  ('1049', 'PAPER PLATE', 'NK BIO PLATE 10*10 PKT', 'PKT', 0, 784, 'Active'),
  ('1050', 'PAPER PLATE', 'NK BIO PLATE 10*12 PKT', 'PKT', 0, 672, 'Active'),
  ('1051', 'PAPER PLATE', 'NK PAPER PLATE "5"inch PKT', 'PKT', 0, 196, 'Active'),
  ('1052', 'PAPER PLATE', 'NK PAPER PLATE "6"inch PKT', 'PKT', 0, 960, 'Active'),
  ('1053', 'PAPER PLATE', 'NK PRINT PLATE UROPEAN 9*10 PKT', 'PKT', 0, 320, 'Active'),
  ('1054', 'PAPER ROLL', 'NK SAREE PRINT ROLL', 'KGS', 0, 724.45, 'Active'),
  ('1055', 'PAPER ROLL', 'NK TABLE CUT SHEET', 'PKT', 0, 250, 'Active'),
  ('1056', 'PAPER ROLL', 'UNBLEACHED PAPER', 'KGS', 0, 12000, 'Active'),
  ('1057', 'PLASTIC CONTAINER', 'VM CONTAINER 1000 ML FLAT NATURAL (600 Nos/BOX)', 'BOX', 0, 5, 'Active'),
  ('1058', 'PLASTIC CONTAINER', 'VM CONTAINER 1000 ML RECTANGLE BLACK (750nos/BOX)', 'BOX', 0, 5, 'Active'),
  ('1059', 'PLASTIC CONTAINER', 'VM CONTAINER 1000 ML RECTANGLE NATURAL (750nos/BOX)', 'BOX', 0, 5, 'Active'),
  ('1060', 'PLASTIC CONTAINER', 'VM CONTAINER 1000 ML TALL NATURAL (1000 Nos/BOX)', 'BOX', 0, 10, 'Active'),
  ('1061', 'PLASTIC CONTAINER', 'VM CONTAINER 100 ML NATURAL (2500 Nos/BOX)', 'BOX', 0, 30, 'Active'),
  ('1062', 'PLASTIC CONTAINER', 'VM CONTAINER 25 ML NATURAL (6000 Nos/BOX)', 'BOX', 0, 10, 'Active'),
  ('1063', 'PLASTIC CONTAINER', 'VM CONTAINER 500 ML NATURAL (1000nos/BOX)', 'BOX', 0, 20, 'Active'),
  ('1064', 'PLASTIC CONTAINER', 'VM CONTAINER 750 ML RECTANGLE BLACK (750 Nos/BOX)', 'BOX', 0, 40, 'Active'),
  ('1065', 'PLASTIC CONTAINER', 'VM CONTAINER 750 ML RECTANGLE NATURAL (750 Nos/BOX)', 'BOX', 0, 10, 'Active'),
  ('1066', 'PLASTIC CUP', 'VM 300 ML PLASTIC CUP WITH LID (1000 NOS/BOX)', 'BOX', 0, 10, 'Active'),
  ('1067', 'PLASTIC CUP', 'VM 350 ML PLASTIC CUP WITH LID (1000 NOS/BOX)', 'BOX', 0, 10, 'Active'),
  ('1068', 'SILVER FOIL', 'ALU FOIL FRESH 72 MTRS (25 NOS)', 'BOX', 0, 80, 'Active'),
  ('1069', 'SILVER FOIL', 'FOIL 18 ECONOMY (100nos/BOX)', 'BOX', 0, 10, 'Active'),
  ('1070', 'SILVER FOIL', 'FOIL 9 MTR ECONOMY (100 NOS/BOX)', 'BOX', 0, 10, 'Active'),
  ('1071', 'THERMO PLATE', 'MILACO "10" INCH ROUND (1800 PCS)', 'BOX', 0, 84, 'Active'),
  ('1072', 'THERMO PLATE', 'MILACO "6" INCH (3200 PCS)', 'BOX', 0, 16, 'Active'),
  ('1073', 'THERMO PLATE', 'MILACO "7" INCH ROUND (3000 PCS)', 'BOX', 0, 16, 'Active'),
  ('1074', 'THERMO PLATE', 'MILACO 4*4 DONA (7500 PCS)', 'BOX', 0, 10, 'Active'),
  ('1075', 'TISSUE', 'CUTTING PAPER FIRST ( CC ) (60 PKT/BAG)', 'BOX', 0, 50, 'Active'),
  ('1076', 'TISSUE', 'TISSU NORMAL ( CC ) (60 PKT/BAG)', 'BOX', 0, 20, 'Active'),
  ('1077', 'WOODEN SPOON', 'WOODEN SPOON 140 MM ( MAGIC/100 PKT)', 'BOX', 0, 25, 'Active'),
  ('1078', 'WOODEN SPOON', 'WOODEN SPOON 160 MM ( MAGIC/ 100 PKT)', 'BOX', 0, 25, 'Active'),
  ('1079', 'OTHER', 'IDEA MW 10*14 (30KG)', 'BOX', 0, 49, 'Active'),
  ('1080', 'OTHER', 'IDEA MW 16*20 (30KG)', 'BOX', 0, 60, 'Active'),
  ('1081', 'OTHER', 'IDEA WM 13*16 (30KG)', 'BOX', 0, 92, 'Active'),
  ('1082', 'OTHER', 'HM SHEET 12/12 (30KG)', 'BOX', 0, 10, 'Active'),
  ('1083', 'OTHER', 'HM SHEET 15/15 (30KG)', 'BOX', 0, 10, 'Active'),
  ('1084', 'OTHER', 'HM SHEET 18/18 (30KG)', 'BOX', 0, 10, 'Active'),
  ('1085', 'OTHER', 'EZEE CLING FILM 600 MTR (6 NOS)', 'BOX', 0, 150, 'Active'),
  ('1086', 'OTHER', 'EZEE CLING FILM 30 MTR (60 NOS)', 'BOX', 0, 50, 'Active'),
  ('1087', 'OTHER', 'EZEE CLING FILM 100 MTR (50 NOS)', 'BOX', 0, 20, 'Active'),
  ('1088', 'OTHER', 'EZEE BOUFFANT CAP BLACK (300 PCS)', 'BOX', 0, 3, 'Active'),
  ('1089', 'OTHER', 'EZEE BOUFFANT CAP WHITE (300 PCS)', 'BOX', 0, 3, 'Active'),
  ('1090', 'OTHER', 'TAJ TOOTHPICK (50 NOS)', 'BOX', 0, 50, 'Active'),
  ('1091', 'OTHER', 'PAPER STRAW 8MM (180 PKT)', 'BOX', 0, 7, 'Active'),
  ('1092', 'OTHER', 'PAPER STRAW 6MM (315 PKT)', 'BOX', 0, 21, 'Active')
on conflict (id) do update set
  category = excluded.category,
  name = excluded.name,
  unit = excluded.unit,
  price = excluded.price,
  stock = excluded.stock,
  status = excluded.status;

-- 3. Sample Shops (for testing only — safe to delete later)
insert into public.shops (id, name, area, phone, added_by)
values
  ('SHP-01', 'Al Noor Grocery', 'Deira', '050-000-1001', 'Sample Seed'),
  ('SHP-02', 'City Mart Minimart', 'Bur Dubai', '050-000-1002', 'Sample Seed'),
  ('SHP-03', 'Sunrise Cafe & Catering', 'Al Qusais', '050-000-1003', 'Sample Seed')
on conflict (id) do nothing;

-- 4. Quick verification summary
select
  (select count(*) from public.products) as products_count,
  (select count(*) from public.shops) as sample_shops_count,
  (select company_name from public.app_settings where id = 1) as company_name;
