-- 024_update_category_icons.sql
-- Updates category icons to better match each category:
--   graphics-card: Cpu  → Microchip  (GPU chip appearance)
--   accessories:   Cable → Package   (generic accessories, not just cables)
-- All other icons are already accurate matches — no change needed.
-- Idempotent: safe to re-run.

begin;

-- 1. Update categories table.
update categories set icon = 'Microchip' where slug = 'graphics-card';
update categories set icon = 'Package'   where slug = 'accessories';

-- 2. Update the homepage category strip payload in cms_sections.
update cms_sections
set payload = $json${"cards":[
  {"slug":"graphics-card",     "name":"Graphics Card",     "icon":"Microchip",    "href":"/category/graphics-card"},
  {"slug":"printer-scanner",   "name":"Printer/Scanner",   "icon":"Printer",      "href":"/category/printer-scanner"},
  {"slug":"cctv",              "name":"CCTV Product",      "icon":"Cctv",         "href":"/category/cctv"},
  {"slug":"cabinet",           "name":"Cabinet",           "icon":"PcCase",       "href":"/category/cabinet"},
  {"slug":"monitor",           "name":"Monitor",           "icon":"Monitor",      "href":"/category/monitor"},
  {"slug":"accessories",       "name":"Accessories",       "icon":"Package",      "href":"/category/accessories"},
  {"slug":"keyboard-mouse",    "name":"Keyboard / Mouse",  "icon":"Keyboard",     "href":"/category/keyboard-mouse"},
  {"slug":"projector",         "name":"Projector",         "icon":"Projector",    "href":"/category/projector"},
  {"slug":"pen",               "name":"Pen",               "icon":"Pen",          "href":"/category/pen"},
  {"slug":"ram",               "name":"RAM",               "icon":"MemoryStick",  "href":"/category/ram"},
  {"slug":"power-supply",      "name":"Power Supply",      "icon":"PlugZap",      "href":"/category/power-supply"},
  {"slug":"hdd-ssd",           "name":"HDD/SSD",           "icon":"HardDrive",    "href":"/category/hdd-ssd"},
  {"slug":"motherboard",       "name":"Motherboard",       "icon":"CircuitBoard", "href":"/category/motherboard"},
  {"slug":"speaker-headphone", "name":"Speaker/Headphone", "icon":"Headphones",   "href":"/category/speaker-headphone"}
]}$json$::jsonb
where surface = 'home' and kind = 'category_strip';

commit;
