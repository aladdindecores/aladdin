-- Every colour of the shared library can be chosen for an option (variant) of a product.
--
-- The seller form stores an option's colour by the library colour's stable code, and the database only accepts the
-- keys of `marketplace_attribute_options` for the `color` attribute, so it rejected every library colour that had no
-- option row ("mp:attribute_invalid:color"). This adds the 50 missing library colours, with their library name
-- and value, after the existing ones. `light_gray` and `dark_gray` are the existing `light_grey` / `dark_grey` options
-- (the form maps them), so the filters and the cards' swatches list each grey once. Nothing existing is changed.
insert into public.marketplace_attribute_options (attribute_id, key, name_ar, name_en, swatch_hex, sort_order)
select d.id, v.option_key, v.name_ar, v.name_en, v.swatch_hex, v.sort_order
from (values
  ('ivory', 'عاجي', 'Ivory', '#f7f1dc', 200),
  ('sand', 'رملي', 'Sand', '#d8c7a6', 210),
  ('champagne', 'شامبانيا', 'Champagne', '#e6d3b1', 220),
  ('gray', 'رمادي', 'Gray', '#9a9a9a', 230),
  ('charcoal', 'فحمي', 'Charcoal', '#36454f', 240),
  ('graphite', 'جرافيت', 'Graphite', '#3c3f44', 250),
  ('brown', 'بني', 'Brown', '#7a5230', 260),
  ('chocolate', 'شوكولاتة', 'Chocolate', '#5a3825', 270),
  ('coffee', 'قهوة', 'Coffee', '#6f4e37', 280),
  ('tan', 'بني رملي', 'Tan', '#c9a27a', 290),
  ('camel', 'جملي', 'Camel', '#c19a6b', 300),
  ('taupe', 'رمادي بني', 'Taupe', '#8b7b6b', 310),
  ('wenge', 'ونجي', 'Wenge', '#3b2a25', 320),
  ('mahogany', 'ماهوجني', 'Mahogany', '#6b2d1f', 330),
  ('terracotta', 'تيراكوتا', 'Terracotta', '#b96f52', 340),
  ('dark_red', 'أحمر داكن', 'Dark Red', '#8b1a1a', 350),
  ('light_red', 'أحمر فاتح', 'Light Red', '#e57373', 360),
  ('crimson', 'قرمزي', 'Crimson', '#dc143c', 370),
  ('burgundy', 'خمري', 'Burgundy', '#6d1a36', 380),
  ('maroon', 'عنابي', 'Maroon', '#800000', 390),
  ('brick', 'طوبي', 'Brick', '#a0452e', 400),
  ('coral', 'مرجاني', 'Coral', '#f26b5b', 410),
  ('salmon', 'سلموني', 'Salmon', '#fa8072', 420),
  ('light_pink', 'وردي فاتح', 'Light Pink', '#f6d5de', 430),
  ('dusty_rose', 'وردي مغبر', 'Dusty Rose', '#c98b8b', 440),
  ('fuchsia', 'فوشيا', 'Fuchsia', '#c2185b', 450),
  ('dark_orange', 'برتقالي داكن', 'Dark Orange', '#c85a00', 460),
  ('peach', 'خوخي', 'Peach', '#ffcba4', 470),
  ('light_yellow', 'أصفر فاتح', 'Light Yellow', '#fff3a3', 480),
  ('mustard', 'خردلي', 'Mustard', '#d4a017', 490),
  ('dark_green', 'أخضر داكن', 'Dark Green', '#1b4d2b', 500),
  ('light_green', 'أخضر فاتح', 'Light Green', '#8bc34a', 510),
  ('olive', 'زيتي', 'Olive', '#6b7a2f', 520),
  ('khaki', 'كاكي', 'Khaki', '#bdb76b', 530),
  ('sage', 'مريمية', 'Sage', '#8fa88a', 540),
  ('mint', 'نعناعي', 'Mint', '#a8ddb5', 550),
  ('lime', 'ليموني', 'Lime', '#a4c639', 560),
  ('emerald', 'زمردي', 'Emerald', '#046307', 570),
  ('teal', 'أخضر مزرق', 'Teal', '#1f7a7a', 580),
  ('dark_blue', 'أزرق داكن', 'Dark Blue', '#123a6d', 590),
  ('light_blue', 'أزرق فاتح', 'Light Blue', '#7db4e6', 600),
  ('sky_blue', 'أزرق سماوي', 'Sky Blue', '#87ceeb', 610),
  ('baby_blue', 'أزرق بيبي', 'Baby Blue', '#bfd9f2', 620),
  ('royal_blue', 'أزرق ملكي', 'Royal Blue', '#2b4fbf', 630),
  ('navy', 'كحلي', 'Navy', '#14213d', 640),
  ('petrol', 'بترولي', 'Petrol', '#1f4e5f', 650),
  ('lavender', 'لافندر', 'Lavender', '#b9a7d8', 660),
  ('lilac', 'ليلكي', 'Lilac', '#c8a2c8', 670),
  ('plum', 'برقوقي', 'Plum', '#6e3b5f', 680),
  ('mauve', 'موف', 'Mauve', '#b08ca8', 690)
) as v(option_key, name_ar, name_en, swatch_hex, sort_order)
cross join public.marketplace_attribute_definitions d
where d.key = 'color'
on conflict (attribute_id, key) do nothing;
