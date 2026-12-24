---
name: Grafit
description: The visual system of ETNOS. Grafit neutral surfaces by default (with automatic dawn/dusk Warm Plum transition), Catatan lapangan as an optional base, heavy Geist type, 3-seed OKLCH hairlines, 1040px 3-column shell, and restrained swing(t) motion.
colors:
  ground-light: "#fafafa"
  surface-light: "#ffffff"
  raised-light: "#f2f2f2"
  border-light: "#e5e5e5"
  ink-light: "#171717"
  muted-light: "#666666"
  ground-dark: "#0a0a0a"
  surface-dark: "#171717"
  raised-dark: "#242424"
  border-dark: "#303030"
  ink-dark: "#f5f5f5"
  muted-dark: "#a1a1a1"
  accent-light: "#1f5ea8"
  accent-dark: "#5c9ce6"
  wash-ink: "#ffffff"
  gap-mark: "#e0a83a"
  class-place: "#4f7a5e"
  class-language: "#a2643a"
  class-people: "#5b6ea8"
  level-matter-sky: "#008b9e"
  level-rock-earth: "#c9892b"
  level-living: "#067132"
  level-mind: "#b54d98"
  level-language-ritual: "#305eb7"
  level-society-rules: "#b32228"
  level-made-knowledge: "#857d0b"
typography:
  display:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "26px"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "22px"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.012em"
  body:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  secondary:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "14.5px"
    fontWeight: 400
    lineHeight: 1.4
  meta:
    fontFamily: "Geist Variable, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.35
    fontFeature: "tnum"
rounded:
  field: "12px"
  thumb: "14px"
  card: "16px"
  sheet: "22px"
  shell: "24px"
  pill: "999px"
spacing:
  row-y: "14px"
  section-top: "28px"
  section-bottom: "24px"
  gutter-phone: "16px"
  gutter: "24px"
components:
  pill:
    backgroundColor: "transparent"
    textColor: "{colors.ink-light}"
    rounded: "{rounded.pill}"
    height: "36px"
    padding: "0 14px"
  pill-selected:
    backgroundColor: "{colors.ink-light}"
    textColor: "{colors.surface-light}"
    rounded: "{rounded.pill}"
  row:
    textColor: "{colors.ink-light}"
    typography: "{typography.title}"
    padding: "14px 24px"
  thumbnail:
    rounded: "{rounded.thumb}"
    size: "76px"
  button-primary:
    backgroundColor: "{colors.ink-light}"
    textColor: "{colors.surface-light}"
    rounded: "{rounded.pill}"
    height: "42px"
    padding: "0 20px"
---

# Design System: Grafit

## Overview

**Creative North Star: "Grafit"**

Graphite is a pencil's core: neutral, heavy when pressed, sharp at the edge. ETNOS uses it as the whole system. Surfaces are near-white or near-black graphite. Type does the work that colour and decoration do elsewhere: heavy titles, plain body, quiet meta lines. The only images with character are the ink-print landscapes of Tanah Papua and the photographs that come with news and pages.

The register comes from Threads and X, where ETNOS started: one centred column inside a rounded shell card, rows that run to the column edges on hover, pills for every choice, thumbnails on the right. It has Swiss roots (a grotesk typeface, hierarchy by weight and size, flush left, no ornament) without a strict Swiss grid. It is a social product first, so it reads at thumb speed on a phone over a slow connection.

Grafit was named on 20 November 2026 after the Jelajah redesign, which is the reference surface. **Grafit** is the default base (clean graphite neutrals in light and dark, with automatic dawn/dusk Warm Plum ambient transition in clock mode). **Catatan lapangan** (field-notes paper by day and Midnight Violet plum `#2c1320` by night), along with Kabut, Kertas, Batu, and Tinta, remain optional reader choices.

**Key Characteristics:**
- Grafit neutral surfaces by default with 3-seed OKLCH derived tokens (`--surface-hairline` at 8% to 10% foreground mix, `--surface-tint` soft brand wash) and automatic dawn/dusk Warm Plum transition.
- True 3-column responsive shell visible down to `1040px` (125% laptop zoom): `72px` compact left icon rail with the geometric brand square dot (`■`) and `2.1px` Lucide strokes at `1040px..1239px`, expanding to a full `228px` sidebar at `>= 1240px`, keeping global search in the top bar, the centered `580px..640px` reading measure, and the sticky right context rail (plural `Kabar`, active `Komunitas`, `Jejak Hari` 12-week tiles, One `Ensiklopedia`).
- Heavy titles (700 to 800), 15 to 16px body, 13.5px meta (`tabular-nums`).
- Restrained motion physics: gentle overshoot `swing(t)` (`--ease-swing: cubic-bezier(0.34, 1.32, 0.64, 1)`) and fast-alpha small-travel entrances (`vibe-enter`, `6px` travel, full opacity at 50%), zero animation on window resize or idle indicators, and strict `prefers-reduced-motion` clamping.
- Physical degradation via `@media print` smart-paper rules (*Cetak*, *Lembar Ajar*, *Kartu Asal*, *Cetak Buletin*) that strip shell chrome into ink-saving high-contrast monochrome.
- Open rows and pills instead of nested cards; one cover primitive (`cover-wash`) for image-led cards.

## Colors

The palette derives from three perceptual seeds (`bg`, `fg`, `accent`) via CSS `color-mix(in oklch, ...)`. The default base is Grafit; Catatan lapangan is the warm editorial alternative.

### Primary
- **Default accent** (`--brand`, `#1f5ea8` calm dark-sky blue in Grafit, paired with Warm Plum dawn/dusk transitions): used for the current tab bar, active links, focus rings, `Jejak Hari` intensity scale, and small selected states. Never for large fills or decorative outline pills.
- **Accent blue** (`#1f4e8c`): available as the *Tinta danau* choice.

### Grafit (default base)
- **Grafit Ground** (#fafafa light / #0a0a0a dark): the page behind the shell card (`--page-ground`).
- **Grafit Surface** (#ffffff / #171717): the shell card and sheets.
- **Grafit Raised** (#f2f2f2 / #242424): secondary fills, hover backgrounds, thumbnails while loading.
- **Grafit Border** (#e5e5e5 / #303030, plus OKLCH `--surface-hairline`): hairlines between sections and rows.
- **Grafit Ink** (#171717 / #f5f5f5): text and the primary button.
- **Grafit Muted** (#666666 / #a1a1a1): meta lines and secondary labels.

### Catatan lapangan (optional base)
- **Ground** (#ebe2d2 paper / #2c1320 plum): the page behind the shell card (`--page-ground`).
- **Surface** (#f5eee2 / #351a29): the shell card and sheets.
- **Raised** (#e9dfcd / #422536): secondary fills, hover backgrounds.
- **Border** (#d6c7b1 / #553245): hairlines.
- **Ink** (#2c1320 / #f3eadd): text and the primary button. Plum ink on paper is 14.9:1; paper ink on plum is 14.4:1.
- **Muted** (#6c5760 / #c9aebb): meta lines.

### Data colours
- **Tempat** (#4f7a5e), **Bahasa** (#a2643a), **Masyarakat** (#5b6ea8): classes of entries on the knowledge map and its legend.
- **Celah** (#e0a83a): the ring that marks a gap (an entry without a wiki page). Used only on the map.
- **Level bands** on the observatory (`apps/web/src/shared/world-scale.ts`): seven colours for the seven bands of the Integrative Levels Classification, used in every lens of the knowledge map, its legend and the entry panel. Light theme: Materi dan langit #008b9e, Batuan dan bumi #c9892b, Makhluk hidup #067132, Pikiran #b54d98, Bahasa dan ritus #305eb7, Masyarakat dan aturan #b32228, Buatan dan pengetahuan #857d0b. Dark theme: #0097ab, #c68627, #1d7d3e, #c664a8, #4777d2, #be2e31, #918112. Both sets pass a palette validator for lightness, chroma and contrast, with adjacent colour-blind separation in the 6 to 8 band. That is why the legend always names each band and the chart has a list view. The three bands that hold things today (rock and earth, language and ritual, society and rules) are well apart for every reader.

### Named Rules
**The Graphite Rule.** Colour carries meaning or nothing. The accent marks the current or focused thing; data colours mark classes on maps. Decoration stays neutral.

**The Hover Fill Rule.** Hover is a 4% mix of the foreground into the background (`color-mix(in oklab, var(--foreground) 4%, transparent)`), never a dark fill. A hover that turns a control black reads as a click.

## Typography

**Body and display font:** Geist Variable (with sans-serif)

**Character:** one grotesk family at many weights. Hierarchy comes from size and weight, not from a second typeface.

### Hierarchy
- **Display** (800, 26px at 768px and wider, 22px on phones, line-height 1.15, -0.02em): section titles on Jelajah and the wiki front.
- **Title** (700, 16px, 1.3, -0.012em): row titles, clamped to two lines.
- **Body** (400, 15px, 1.55): posts and page text, up to about 68 characters per line.
- **Secondary** (400, 14.5px, 1.4, foreground at 78%): row summaries, clamped to two lines.
- **Meta** (400, 13.5px, 1.35, muted, tabular numbers): dates, counts, sources.

### Named Rules
**The One Family Rule.** No serif specimens and no second display face. Earlier serif word specimens made Jelajah read like an old blog.

**The Rare Eyebrow Rule.** Small labels above titles are allowed only where they fit visually, and rarely.

## Layout

One column inside the shell card, with the sidebar on the left on desktop and the dock at the bottom on phones. Sections run full width inside the card with padding 28px on top and 24px on the sides and bottom (16px on phones), separated by a hairline. Rows bleed to the column edges with `margin: 0 calc(var(--gutter) * -1)` so their hover fill reaches the card edges. Horizontal scrollers (places) fade out on the right with a mask. Section order on Jelajah: Kabar hari ini, Sedang dibicarakan, Komunitas dan lembaga, then one Ensiklopedia section (Tempat rail, Bahasa block, kind cards, Kategori lain, Topik, Peta pengetahuan, and a link to the full index at `/wiki`). Jelajah is the one door to the Ensiklopedia (owner, 28 November 2026); `/wiki` is a page under it.

## Elevation & Depth

Flat by default. Depth comes from the ground and surface difference (the shell card sits on the page ground), from hairlines, and from translucent blurred bars (sticky tabs, map controls) over content. Sheets and dialogs use the shadcn defaults. Cover cards get depth from the wash over the image, not from shadows.

### Named Rules
**The Flat Card Rule.** Cards do not float. A card is a rounded image or a hairline group, never a shadowed box inside another box.

## Shapes

Every radius in ETNOS comes from four tokens defined in `apps/web/src/styles/base.css` (8 December 2026). The token tells the reader what kind of object they are looking at.

- **`--r-pill` (999px)** for every button, chip, filter, badge and round icon control. Nothing rectangular acts as a button.
- **`--r-field` (12px)** for text inputs, textareas, selects, popovers, dropdown menus and sidebar menu rows.
- **`--r-card` (16px)** for resting cards, callouts, map tiles and thumbnails (14px on compact 76px row thumbnails, with an inset 1px ring at 8% foreground so light images keep an edge).
- **`--r-sheet` (22px)** for cover cards, dialogs and sheets (24px on the main shell card, 26px to 28px on full welcome and compose dialogs).

## Components

### Rows (`ExploreRow.svelte`)
- **Shape:** full-bleed list item, padding 14px by the gutter.
- **Content:** heavy title, optional summary, meta line; optional 76px thumbnail on the right.
- **Hover / focus:** the 4% fill; focus is a 2px ring inset by 2px.

### Pills
- **Style:** 36px tall, 14px horizontal padding, hairline border, 13.5px at weight 550.
- **Selected:** ink background, surface text (segmented groups and lenses).
- **Ghost pill:** the last pill in a set, linking to the full list ("Semua N topik").

### Cover wash (`styles/screens/cover-wash.css`)
- **Character:** full-bleed art, a dark wash from the bottom, a white meta line and a heavy headline. Measured contrast is at least 7.76:1.
- **Use:** the lead news card and other image-led cards. One primitive for all of them.

### Buttons
- **Primary:** ink background, surface text, pill radius (`--r-pill`), 40 to 44px tall, 18 to 22px horizontal padding.
- **Secondary and icon:** shadcn `outline`, `secondary`, `ghost` and `icon*` variants from `$lib/components/ui/button`, all pill or circular (`rounded-full`).

### Navigation
- **Desktop:** shadcn sidebar that stays put (no collapse toggle). The top group is Beranda, Jelajah, Komunitas and *Pustakawan* (the sparkle, with *Aksara* as a 12px muted second line), then the *Posting* button. The reader's own group sits at the foot: Pesan, Aktivitas, Tersimpan, Dasbor (the operator and community stewards), Pengaturan, then the account row, or Pengaturan and *Masuk* for visitors. The Ensiklopedia has no item: Jelajah stays lit on `/wiki` and every `/wiki/*` page, and their crumbs read *Jelajah › Ensiklopedia › …* (`JelajahCrumbs.svelte`).
- **Phones:** a floating dock (Beranda, Jelajah, Masuk or the reader's own items, Menu).
- **Section tabs:** a sticky rail with the current tab in bold and a 4px rounded bar in the accent.

### Entry panel (`EntityPanel.svelte`)
- **Character:** a shadcn Sheet, right side on desktop (up to 460px), bottom on phones (up to 86% of the screen, 18px top radius). Sections divided by hairlines with 13px muted headings.

### Ensiklopedia front (`EnsiklopediaFront.svelte`, `styles/observatorium.css`, `/wiki`)
- **Character:** the information hierarchy of a superapp on the Jelajah rhythm (one gutter, 24px and 16px on phones; heavy section titles; rows that run to the card edges). Top to bottom: the crumb to Jelajah, title and search; the showcase carousel; the progress line; the kind cards; the map card (`KnowledgeMapCard.svelte`); the tabbed rows; the Katalog Data link.
- **Kind cards (`EnsiklopediaKinds.svelte`, also on Jelajah):** each kind shows a real glimpse of what it holds, never an icon. Cards come in trios, one large beside two stacked small ones from 600px (the second trio mirrored), and one large over two side by side on phones; 18px radius. Tempat is a cover card over the terrain map of Tanah Papua, Makhluk hidup a cover card with a species photo (the tree kangaroo first), Bentang alam a cover card over a hillshade crop of Puncak Jaya pressed to graphite. Bahasa is a plate (3.5% tint) with every language as a dot from Peta Kata, Kamus a plate with one concept in four languages from the published wordlists, Suku a plate with real names. Titles are 800 (24 to 28px large, 19px small) with an honest count under them. A kind with fewer than three entries gets no card and is listed under *Kategori lain* as a hairline row with its count, a few names and a thumbnail where one exists. A foot line names the photo's maker and licence and the basemap.
- **Bahasa block (Jelajah):** a plate with Peta Kata's map as a still picture (`PetaKataGlimpse.svelte`), five languages labelled with their word for *air*, one line of counts, and links to the Bahasa index and Peta Kata.
- **Foot:** *Katalog Data* is a quiet muted link at the end of `/wiki`.
- **Map card:** every point of the public graph in its default layout on a 3% ground, at a fixed 10 by 3 aspect, with the title, a count line and the lens pills that open `/wiki/peta?lens=`.
- **Card row:** 148px square images with 16px radius that scroll sideways, title and kind under each.

### Kind page (`KindPage.svelte`, `/wiki/jenis/:kind`)
- **Character:** a crumb, heavy title and count, then sub-kind circles (60px, 6% tint, the count inside, the label under, the current one filled in the foreground colour) that scroll sideways, a row of viewer thumbnails for kinds with records, status pills and a place pill, then rows. Filters are links, so the address carries them.
- **Bahasa (`BahasaIndex.svelte`, `/wiki/jenis/bahasa`, and `/wiki/jenis/kamus` as `?ada=kamus`):** map first. Peta Kata's map with every language at its point (filled in the family colour where it has words, a faint ring where it has none) and a card on tap, then three lens cards (Peta Kata, Ruang makna, Kamus), the family circles, the filters and the rows.

### Entry page (`EntryPage.svelte`, `EntryRail.svelte`, `/wiki/:slug`)
- **Character:** crumb chain, heavy title, a muted kind line, then the picture (a photo that opens the viewer, or the landscape print for places). Four tabs at most in the sticky section tab bar, except a language entry, which adds *Kamus* after *Tentang* (`LanguageKamus.svelte`); kind modules sit inside *Tentang* after the article and the fact list, and *Dasar label* is a small block at the foot.
- **Letak rail:** in the shell's side rail from 1200px (220px wide between 1200 and 1359px, sticky): an indented tree of the chain with hairline elbows and the current entry in bold with its children, the wilayah adat as an overlay line, then *Komunitas di sini* (avatar rows), *Lembaga terkait* and *Terkait* (hairline rows with the sub-kind on the right). Below 1200px it is a row of chips under the picture, and the *Letak* chip opens the same rail inline.

### Knowledge map (`KnowledgeExplorer.svelte`, `MapStage.svelte`, `stage-layouts.ts`)
- **Character:** one canvas on a 3% tinted ground with one set of points; the lens pill group (*Ukuran dan waktu*, *Tingkat*, *Bidang ilmu*, *Kebutuhan*, *Hubungan*, *Peta*) only changes where the points go, and they move there in 650ms with an ease-in-out curve (a cut with reduced motion). Level is the colour in every lens. Groups are dashed rings with a label above and a count below; an empty group stays visible as a ring marked *belum ada*. Labels carry a surface-coloured halo and hide while points move. Round 36px controls top right (44px on touch screens).
- **Ukuran dan waktu:** a box with three log axes (size, pace, level) that the reader can turn all the way round; axis labels sit on the edges that face the reader. Phones start flat with a *Putar 3D* toggle.
- **Full screen (`KnowledgeMapPage.svelte`, `/wiki/peta`):** the same explorer filling the screen under a 60px bar with *Tutup*; the address keeps the lens and the selected thing.

### Viewer (`Viewer.svelte`, `viewer/*`, `styles/viewer.css`, `/wiki/lihat/:id`)
- **Character:** a full-screen shell with a 60px bar (*Tutup* and the path), the body on the left and a 400px reading panel on the right; on phones the body takes the top 62% and the panel follows. The body is chosen by kind and loaded only when opened: 3D object (WebGL, orbit, two light positions), species (photos, occurrence map, sound), landform (MapLibre relief), images (zoom and pan), sound (waveform and transcript), dataset (table preview).
- **Catalogue strip:** a 64px bar under the body with round step buttons, a tabular counter (*3 / 14*), 44px thumbnails with 10px radius (the current one outlined in the foreground colour, a kind icon when there is no image) and a *Semua* pill. Pulled up, or with *Semua*, it opens a grid of cards above itself (up to 72% of the screen, kind filter pills at the top) that rises in 240ms, or appears at once with reduced motion. On phones the bar gets a grab handle and the thumbnails take their own line.
- **Controls over a body:** round 36px buttons on a translucent surface (44px on touch screens) top right, pill groups for views. Every image shows its maker, licence and source under it; the panel ends with every source and licence of the record.

### Lembaga page (`LembagaPage.svelte`, `/groups/:id`)
- **Character:** the header holds a 64px logo tile (initials on a tint when there is no logo), a heavy title, a muted kind line (jenis · Publik), the lede, place pills and the actions. Then two sections with 22px titles: *Dari lembaga ini* (the lembaga's own text, a hairline fact list for contacts and website, recognition as sourced sentences with a muted disclaimer, community rows) and *Di ensiklopedia* (the claimed entry as a 3% tinted card with the reviewed excerpt and facts). A pending claim is a tinted note with *Setujui* and *Tolak* for the operator.
- **Jenis sections (`CommunityDirectory.svelte`):** the Lembaga tab lists one section per jenis with a 16px title and a muted count, under a row of 44px jump pills that scrolls sideways with the page gutter.

### Community labels (`CommunityLabels.svelte`, `CommunityPlaces.svelte`)
- **Fields:** three stacked fields with a 14px label and a muted hint. Search inputs are 44px. Chosen labels are 34px pills with a 28px round remove button. Matches are a bordered list of 44px rows with the kind on the right. Choosing a Papuan language shows a note on a 9% brand tint. The same component serves creation and the settings modal.
- **On the community page:** about labels as 32px outline pills (a pin icon for places), then one muted line with *Ditulis dalam bahasa …* and *Dikelola oleh …* as underlined links, and *Atur label* for stewards.

### Kios (`KiosBlock.svelte`, `KiosPlace.svelte`)
- **Block:** a 14px title with a bag icon and the switch on the right for whoever manages it; hairline rows of title (14.5px, 650), price and unit in tabular figures, and place; outline buttons *Kirim pesan* and *WhatsApp*; a 12.5px foot line that payment does not go through ETNOS. In the rail from 1360px, and inline above the tabs below that.
- **Opening:** a dialog with the house rules as a bulleted list on a 3% tint, an optional WhatsApp field and *Setuju dan buka*.
- **Kios di …:** an 18px section title in *Tentang* with hairline rows and the seller on the right, or a compact list in the Letak rail from 1200px. It is never shown in both places at once.

### Kamus in posts (`KamusBody.svelte`, `KamusCard.svelte`, `KamusTop.svelte`)
- **Question underline:** a dotted 2px underline in the accent colour, offset 0.22em, on at most three words per post. It is a button, so the keyboard reaches it. Every other word opens the card on tap.
- **Word card:** a solid card in the accent colour with the accent's foreground text, 16px radius, 360px wide next to the word on desktop and a bottom card with 12px margins on phones. Answers and chips are 44px tall; *Ya* is filled with the foreground colour. The source and licence sit under a hairline in 12.5px.
- **Notice card:** the same solid accent fill as a strip above the posts, shown from ten open questions or when claims wait in Periksa. One sentence counts both and one *Periksa* button opens the Kamus deck first, whose last screen continues to the other claims. The separate Periksa bar shows only when there is no Kamus.
- **Mode belajar:** checked words get a 15% tint and a 1.5px bottom line in their class colour, plus a small class letter, so colour is never the only cue. Word class colours reuse the level bands: benda #067132 (dark #1d7d3e), kerja #305eb7 (#4777d2), sifat #b54d98 (#c664a8), lainnya #857d0b (#918112). The legend names each class.
- **Kamus card in a thread (`KamusThreadCard.svelte`):** a hairline card (16px radius) under the post it belongs to, with the same Aksara header as the Acara cards (sparkle mark, *Aksara*, the AI badge) and, for more than one word, a tabular *1 / 2* counter and 36px round step buttons on the right. One sentence from Aksara, then an Embla rail of words on a 3.5% tint (14px radius): the headword at 22px and 800 with a muted *ditulis "…"* when the post spells it otherwise, the source's meaning in quotes at 16px and 650, and the citation, page and licence in 12.5px muted. *Ya* is a filled 40px pill, *Bukan* an outline pill and *Tidak tahu* a ghost pill. *Bukan* swaps the pills for a 44px field (*Tulis arti yang dipakai sekarang*) with *Kirim* and *Batal*; an answer becomes one line with a check in the accent colour.
- **Cetak kamus:** a white page with two columns of entries by first letter, sources and licences in the footer; the print stylesheet hides everything else.

### Percakapan (`TentangPicker.svelte`, `TandaiPrompt.svelte`, the Percakapan tab of `EntryPage.svelte`)
- **In the composer:** chosen entries are 34px outline pills with a 28px round remove button, followed by a *Tentang* pill that opens a 44px search with a bordered list of 44px rows (kind on the right). Names found in the text are dashed 34px pills with a plus and the kind in muted 12.5px, after a muted *Disebut di tulisan*, and an *Abaikan* text button ends the row.
- **Tandai card:** one floating card (16px radius, hairline, soft shadow) centred at the bottom, above the dock on phones, with the question in 15px and the entry in 700, a muted line under it, and buttons at least 64 by 40px. A shared name shows one outline button per kind. It rises 8px in 220ms, or appears at once with reduced motion.
- **The tab:** the *Tulis tentang …* primary button and the *Termasuk tempat di dalamnya* switch on one line, then a 13px muted count line over a hairline. Each post has a 13px muted source line with a small icon (tag, people or pin) above its card, and an underlined link when it names a community or a place inside. Paging is a 40px outline pill. The empty state is a 17px title, one muted sentence and the primary button.

## Do's and Don'ts

### Do:
- **Do** use components from shadcn-svelte and bits-ui wherever they fit; copy their markup by hand only where a page cannot import them (the identity host's server pages).
- **Do** vary the component per section (lead card, rows, pills, avatar rows, scroller) on the same spacing rhythm.
- **Do** keep section titles at 22 to 26px and weight 800, rows at 16px and 700.
- **Do** use the 4% hover fill and the accent focus ring.
- **Do** follow `docs/voice.md` and `docs/naming.md` for every visible word.

### Don't:
- **Don't** bring back heavy rules, serif word specimens or open hairline lists without hierarchy.
- **Don't** nest cards in cards or add drop shadows to cards.
- **Don't** use colour for decoration; the accent and data colours carry meaning only.
- **Don't** let a sticky bar cover the shell card's rounded corners.
- **Don't** put interactive maps in lists; lists get static thumbnails, detail pages get the live map.
