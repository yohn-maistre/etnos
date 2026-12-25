/**
 * The shared stylesheet of every Situs (served at /situs/_/situs.css). Seven templates share one clean system:
 * Geist for text, one subset display face per template, five contrast-checked palette roles per colour,
 * square media/fields, pill buttons, and an 80-step geometric em ladder so names fit without inline styles.
 */
import { EM_LADDER_CSS } from './situs-fit.ts'
import { PALETTE } from './situs-theme.ts'

const fontFaces = [
  '@font-face{font-family:"Geist";src:url(/fonts/situs/geist.woff2) format("woff2");font-weight:400 700;font-style:normal;font-display:swap}',
  '@font-face{font-family:"Schibsted Grotesk";src:url(/fonts/situs/schibsted.woff2) format("woff2");font-weight:800;font-style:normal;font-display:swap}',
  '@font-face{font-family:"Big Shoulders Display";src:url(/fonts/situs/bigshoulders.woff2) format("woff2");font-weight:900;font-style:normal;font-display:swap}',
  '@font-face{font-family:"Newsreader";src:url(/fonts/situs/newsreader.woff2) format("woff2");font-weight:500;font-style:normal;font-display:swap}',
  '@font-face{font-family:"Cormorant Garamond";src:url(/fonts/situs/cormorant.woff2) format("woff2");font-weight:600;font-style:normal;font-display:swap}',
  '@font-face{font-family:"Literata";src:url(/fonts/situs/literata.woff2) format("woff2");font-weight:600;font-style:normal;font-display:swap}',
  // Metric-tuned local fallbacks minimize layout shift before webfonts finish swapping.
  '@font-face{font-family:"Newsreader Fallback";src:local("Georgia"),local("Times New Roman");size-adjust:99%;ascent-override:94%;descent-override:24%}',
  '@font-face{font-family:"Cormorant Fallback";src:local("Georgia"),local("Times New Roman");size-adjust:92%;ascent-override:95%;descent-override:26%}',
  '@font-face{font-family:"Literata Fallback";src:local("Georgia"),local("Times New Roman");size-adjust:103%;ascent-override:96%;descent-override:24%}',
].join('\n')

const paletteLight = PALETTE.map(
  (p) => `.c-${p.id},.p-${p.id}{--field:${p.light.field};--on:${p.light.on};--ink:${p.light.ink};--tint:${p.light.tint};--step:${p.light.step}}`,
).join('\n')
const paletteDark = PALETTE.map(
  (p) => `.c-${p.id},.p-${p.id}{--field:${p.dark.field};--on:${p.dark.on};--ink:${p.dark.ink};--tint:${p.dark.tint};--step:${p.dark.step}}`,
).join('\n')

export const SITUS_CSS = `${fontFaces}
${paletteLight}
:root{--text:"Geist",system-ui,sans-serif;--ink-0:#141414;--muted:#575757;--gutter:20px;--max:1200px;--gap:72px;--s-small:14px;--s-body:17px;--s-lead:clamp(20px,1.1rem + .5vw,24px);--s-head:clamp(28px,1.2rem + 2.4vw,48px);--r-pill:999px;--r-field:12px;--r-card:16px;--r-sheet:22px;color-scheme:light dark}
@media (prefers-color-scheme:dark){
${paletteDark}
:root{--ink-0:#f1f1f1;--muted:#a9a9a9}
}
@media (min-width:720px){:root{--gutter:40px;--gap:112px}}
@media (min-width:1100px){:root{--gutter:56px;--gap:136px}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;scroll-behavior:smooth}
@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
body{margin:0;background:var(--tint);color:var(--ink-0);font:400 var(--s-body)/1.55 var(--text);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;caret-color:var(--ink)}
::selection{background:color-mix(in oklab,var(--ink) 22%,transparent)}
h1,h2,h3,p,dl,dd,ul,ol,figure{margin:0}
ul,ol{padding:0;list-style:none}
img{display:block;max-width:100%;height:auto}
a{color:inherit;text-underline-offset:.18em;text-decoration-thickness:.07em}
:focus-visible{outline:2px solid var(--ink);outline-offset:3px}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.on-field :focus-visible,.lebih :focus-visible{outline-color:var(--on)}
.wrap{width:100%;max-width:calc(var(--max) + 2 * var(--gutter));margin:0 auto;padding:0 var(--gutter)}
.i{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;vertical-align:-2px}
.muted{color:var(--muted)}
.skip{position:absolute;left:-9999px}
.skip:focus{left:16px;top:8px;z-index:20;background:var(--step);color:var(--ink-0);padding:8px 16px;border-radius:var(--r-pill)}

/* Shared ETNOS bar: neutral tone step, 40px, never sticky, no blur. */
.bar{background:var(--step);font-size:13.5px;color:var(--muted)}
.bar .wrap{display:flex;justify-content:space-between;align-items:center;min-height:40px;gap:12px;padding-top:8px;padding-bottom:8px}
.bar a{text-decoration:underline;text-decoration-color:color-mix(in oklab,currentColor 40%,transparent);display:inline-flex;gap:4px;align-items:center;white-space:nowrap}
.bar a:hover{color:var(--ink-0);text-decoration-color:currentColor}
.bar b{color:var(--ink-0);font-weight:700}
.bar .uji{font-weight:600;color:var(--ink)}
.bar-right{display:none!important}
@media (min-width:520px){.bar-right{display:inline-flex!important}}

/* Page head: name small and up to four anchor links, scrollable on phones. */
.head .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px 20px;min-height:56px}
.head .nm{display:inline-flex;align-items:center;gap:10px;font-weight:700;font-size:15px;text-decoration:none;min-width:0}
.head .nm span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.brand-logo{width:28px;height:28px;object-fit:cover}
.mono-logo{display:inline-grid;place-items:center;flex:none;width:28px;height:28px;background:var(--step);color:var(--ink);font-weight:800;font-size:12px}
.head nav{display:flex;gap:16px;font-size:15px;overflow-x:auto;scrollbar-width:none;max-width:100%}
.head nav::-webkit-scrollbar{display:none}
.head nav a{display:inline-flex;align-items:center;min-height:44px;text-decoration:none;color:var(--muted);white-space:nowrap}
.head nav a:hover{color:var(--ink-0)}
@media (max-width:540px){.head .wrap{padding-top:6px;padding-bottom:4px;gap:2px 16px}.head nav{width:100%;font-size:14px;gap:14px}}

/* Primary action pill: 48px tall in the lembaga's field colour, inverted on field heroes. */
.btn{display:inline-flex;align-items:center;gap:8px;min-height:48px;padding:0 22px;border-radius:var(--r-pill);background:var(--field);color:var(--on);text-decoration:none;font-weight:600;font-size:15.5px;white-space:nowrap}
.btn:hover{opacity:.92}
.btn-start{align-self:flex-start}
.btn-gap{margin-top:28px}
.on-field .btn{background:var(--on);color:var(--field)}
.link{font-weight:600;text-decoration:none;display:inline-flex;gap:6px;align-items:center;color:var(--ink)}
.link:hover{text-decoration:underline}

section.blk{padding:var(--gap) 0 0}
.h2{font-family:var(--display,var(--text));font-weight:var(--dw,700);font-size:var(--s-head);line-height:1.02;letter-spacing:var(--dt,-.025em);margin-bottom:28px;max-width:18ch;text-wrap:balance}
.mt-10{margin-top:10px}.mt-12{margin-top:12px}.mt-14{margin-top:14px}.mt-16{margin-top:16px}.mt-18{margin-top:18px}.block-meta{display:block;margin-top:10px}.fw-600{font-weight:600}.fs-small{font-size:var(--s-small)}

/* Fact list: label over value on one tone step, zero rules. */
.facts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px 24px;background:var(--step);padding:24px}
.facts dt{font-size:var(--s-small);color:var(--muted)}
.facts dd{font-weight:600;font-size:16.5px;line-height:1.35}
.facts dd a{text-decoration-color:color-mix(in oklab,var(--ink) 50%,transparent)}
@media (min-width:900px){.facts{grid-template-columns:repeat(auto-fit,minmax(170px,1fr));padding:28px 32px}}
.facts .src{display:block;font-weight:400;font-size:13.5px;color:var(--muted);margin-top:2px}

.tentang{display:grid;gap:32px}
.tentang .lead{font-size:var(--s-lead);line-height:1.4;max-width:34ch;font-weight:500}
.tentang .prose{display:grid;gap:14px;max-width:62ch}
@media (min-width:900px){.tentang .cols{display:grid;grid-template-columns:1.1fr 1fr;gap:56px;align-items:start}}

/* Kegiatan: rows with picture on the right, feature lead when photos exist. */
.rows>li>a{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:16px;padding:18px 0;text-decoration:none;align-items:start}
.rows>li>a:hover strong{text-decoration:underline;text-decoration-color:var(--ink)}
.rows strong{display:block;font-size:18px;line-height:1.3}
.rows .meta{font-size:var(--s-small);color:var(--muted);display:block;margin-top:4px}
.rows img{width:96px;height:96px;object-fit:cover;background:var(--step)}
@media (min-width:720px){.rows img{width:160px;height:110px}}
.feature{display:grid;gap:14px;text-decoration:none;margin-bottom:12px}
.feature img{width:100%;aspect-ratio:4/3;object-fit:cover;background:var(--step)}
.feature strong{font-family:var(--display,var(--text));font-weight:var(--dw,700);letter-spacing:var(--dt,-.025em);font-size:clamp(26px,6vw,44px);line-height:1.02;color:var(--ink)}
@media (min-width:900px){.feature{grid-template-columns:1.3fr 1fr;align-items:end;gap:40px}}

/* Acara: date set large in the display face beside event title. */
.acara li>a{display:grid;grid-template-columns:88px minmax(0,1fr);gap:16px;padding:16px 0;align-items:baseline;text-decoration:none}
.acara .d{font-family:var(--display,var(--text));font-weight:var(--dw,700);font-size:44px;line-height:.9;color:var(--ink);font-variant-numeric:tabular-nums lining-nums}
.acara .d small{display:block;font-family:var(--text);font-size:14px;font-weight:600;margin-top:6px;color:var(--ink-0)}
.acara strong{font-size:18px;display:block;line-height:1.3}
.acara li>a:hover strong{text-decoration:underline}
.acara .muted{display:block;margin-top:3px;font-size:var(--s-small)}
@media (min-width:900px){.acara{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 40px}}

/* Galeri: editorial mosaic. */
.gal{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}
.gal img{width:100%;height:100%;object-fit:cover;aspect-ratio:1;background:var(--step)}
.gal li:first-child{grid-column:span 6}
.gal li:first-child img{aspect-ratio:16/10}
.gal li{grid-column:span 3}
@media (min-width:900px){.gal li{grid-column:span 2}.gal li:first-child{grid-column:span 4;grid-row:span 2}.gal li:first-child img{aspect-ratio:auto}}

/* Komunitas: names run together as one display paragraph. */
.names{font-family:var(--display,var(--text));font-weight:var(--dw,700);letter-spacing:var(--dt,-.02em);font-size:clamp(30px,7.4vw,64px);line-height:1.08;max-width:24ch}
.names a{text-decoration:none}
.names a:nth-child(odd){color:var(--ink)}
.names a:hover{text-decoration:underline}
.names .sep{color:var(--muted)}

/* Kios: clean price list. */
.menu li{display:flex;justify-content:space-between;gap:16px;padding:14px 0;align-items:baseline}
.menu li a{display:flex;justify-content:space-between;gap:16px;width:100%;text-decoration:none;align-items:baseline}
.menu li a:hover strong{text-decoration:underline}
.menu strong{font-size:18px}
.menu .p{font-variant-numeric:tabular-nums;font-weight:600;white-space:nowrap}

/* Publikasi: pushed right on desktop. */
.pub{display:grid;gap:0}
.pub li a{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 16px;padding:16px 0;text-decoration:none}
.pub li a:hover strong{text-decoration:underline}
.pub strong{font-size:18px}
.pub .k{color:var(--muted);font-size:var(--s-small);grid-column:1}
.pub .i{grid-row:span 2;align-self:center;color:var(--ink)}
@media (min-width:900px){.pubwrap{display:grid;grid-template-columns:1fr 1.4fr;gap:56px;align-items:start}}

/* Kontak: main channel set large as the display line. */
.b-kontak .big{font-family:var(--display,var(--text));font-weight:var(--dw,700);letter-spacing:var(--dt,-.02em);font-size:clamp(26px,4.2vw,46px);line-height:1.05;display:block;text-decoration:none;color:var(--ink);margin:6px 0 28px;overflow-wrap:anywhere}
.b-kontak dl{display:grid;gap:16px 32px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
.b-kontak dt{font-size:var(--s-small);color:var(--muted)}
.b-kontak dd{font-weight:600;overflow-wrap:anywhere}
@media (min-width:900px){.b-kontak .wrap{display:grid;grid-template-columns:1fr 1fr;column-gap:56px;align-items:end}.b-kontak .h2{grid-column:1/-1}.b-kontak .big{margin:0}}

/* Closing band and full-width display name footer. */
.lebih{background:var(--field);color:var(--on);margin-top:var(--gap);padding:56px 0}
.lebih .wrap{display:grid;gap:18px;justify-items:start}
.lebih h2{font-family:var(--display,var(--text));font-weight:var(--dw,700);letter-spacing:var(--dt,-.02em);font-size:var(--s-head);line-height:1.02}
.lebih p{max-width:46ch}
.lebih .btn{background:var(--on);color:var(--field)}
@media (min-width:900px){.lebih .wrap{grid-template-columns:1fr 1fr;align-items:end}.lebih .btn{justify-self:end}}
.foot{padding:48px 0 40px}
.foot .fn.fit{font-size:min(calc(min(100vw - 2 * var(--gutter),var(--max)) / var(--em) * var(--fill,1)),var(--cap,150px));margin-top:0;max-width:none;font-family:var(--display,var(--text));font-weight:var(--dw,700);letter-spacing:var(--dt,-.03em);line-height:.95;color:var(--ink);white-space:nowrap}
.foot p{font-size:var(--s-small);color:var(--muted);margin-top:16px;max-width:60ch}
.fit{white-space:nowrap;overflow-x:clip}
.fit>span{display:block}
.fit{font-size:min(calc(min(100vw - 2 * var(--gutter),var(--max)) / var(--em) * var(--fill,1)),var(--cap,200px))}
.hero{overflow-x:clip}
.plain-title{padding:40px 0 0}

/* Templates ------------------------------------------------------------------------------------------ */
/* sampul */
.t-sampul{--display:"Schibsted Grotesk",var(--text);--dw:800;--dt:-.045em}
.t-sampul .hero{padding:28px 0 0}
.t-sampul .hero .sampul-title{font-family:var(--display);font-weight:800;letter-spacing:-.05em;line-height:.9;color:var(--ink)}
.t-sampul .strip{display:block;width:100%;aspect-ratio:2/1;object-fit:cover;margin:.1em 0 .12em;background:var(--step)}
@media (min-width:900px){.t-sampul .strip{aspect-ratio:5/1}}
.t-sampul .sub{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:16px;margin-top:22px}
.t-sampul .sub p{font-size:var(--s-lead);font-weight:500;max-width:30ch}

/* poster */
.t-poster{--display:"Big Shoulders Display",var(--text);--dw:900;--dt:-.005em}
.t-poster .hero{background:var(--field);color:var(--on);padding:28px 0;min-height:min(58svh,460px);display:flex}
@media (min-width:900px){.t-poster .hero{min-height:min(84svh,740px)}}
.t-poster .hero .wrap{display:flex;flex-direction:column;justify-content:flex-end;gap:22px}
.t-poster .hero h1{font-family:var(--display);font-weight:900;text-transform:uppercase;line-height:.86}
.t-poster .row{display:flex;justify-content:space-between;gap:16px;padding-top:14px;font-weight:600;border-top:4px solid currentColor}
.t-poster .h2,.t-poster .lebih h2{text-transform:uppercase}

/* tanah */
.t-tanah{--display:"Newsreader","Newsreader Fallback",Georgia,serif;--dw:500;--dt:-.02em}
.t-tanah .hero{background:var(--field);color:var(--on);position:relative;overflow:hidden;min-height:min(76svh,640px);display:flex}
.t-tanah .hero .map{position:absolute;right:-10%;bottom:-4%;width:92%;max-height:46%;height:auto;max-width:none;pointer-events:none}
.t-tanah .map .w{fill:color-mix(in oklab,var(--on) 14%,transparent)}
.t-tanah .map .r{fill:color-mix(in oklab,var(--on) 88%,transparent)}
.t-tanah .map .o{fill:none;stroke:color-mix(in oklab,var(--on) 40%,transparent);stroke-width:1.5;vector-effect:non-scaling-stroke}
.t-tanah .hero .wrap{position:relative;z-index:2;display:flex;flex-direction:column;justify-content:flex-start;padding-top:40px;padding-bottom:40px;gap:16px}
.t-tanah .hero h1{font-family:var(--display);font-weight:500;letter-spacing:-.025em;line-height:.98;max-width:12ch}
.t-tanah .hero .kind{font-size:16.5px;font-weight:600;color:color-mix(in oklab,var(--on) 88%,transparent)}
.t-tanah .hero .btn{margin-top:8px;align-self:flex-start;box-shadow:0 0 0 3px var(--field)}
@media (min-width:900px){
  .t-tanah .hero{min-height:min(86svh,760px)}
  .t-tanah .hero .map{right:-6%;bottom:-18%;width:60%;max-height:none}
  .t-tanah .hero .wrap{padding-top:48px}
  .t-tanah .hero .btn{margin-top:auto}
}

/* pesisir */
.t-pesisir{--display:"Schibsted Grotesk",var(--text);--dw:800;--dt:-.04em}
.t-pesisir .hero{position:relative;overflow:hidden;min-height:min(76svh,680px);display:flex;background:var(--step)}
.t-pesisir .hero .map{position:absolute;left:50%;top:4%;width:138%;transform:translateX(-50%);height:auto;max-width:none;pointer-events:none}
@media (min-width:900px){.t-pesisir .hero{min-height:min(80svh,700px)}.t-pesisir .hero .map{left:auto;right:-2%;top:-10%;width:72%;transform:none}}
.t-pesisir .map .ring{fill:none;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.t-pesisir .map .r-gap{stroke:var(--step)}
.t-pesisir .map .r-0{stroke:var(--ink);stroke-opacity:.18}
.t-pesisir .map .r-1{stroke:var(--ink);stroke-opacity:.25}
.t-pesisir .map .r-2{stroke:var(--ink);stroke-opacity:.32}
.t-pesisir .map .r-3{stroke:var(--ink);stroke-opacity:.39}
.t-pesisir .map .r-4{stroke:var(--ink);stroke-opacity:.46}
.t-pesisir .map .r-5{stroke:var(--ink);stroke-opacity:.53}
.t-pesisir .map .r-6{stroke:var(--ink);stroke-opacity:.60}
.t-pesisir .map .r{fill:var(--field)}
.t-pesisir .hero .wrap{position:relative;display:flex;flex-direction:column;justify-content:flex-end;padding-top:36px;padding-bottom:36px;gap:14px}
.t-pesisir .hero h1{font-family:var(--display);font-weight:800;letter-spacing:-.045em;line-height:.92;color:var(--ink);max-width:11ch;background:var(--step);box-shadow:0 0 0 10px var(--step)}
.t-pesisir .hero .kind{font-weight:600}

/* Wilayah band */
.wil{display:grid;gap:24px}
.wil .wname{font-family:var(--display,var(--text));font-weight:var(--dw,700);letter-spacing:var(--dt,-.025em);font-size:clamp(42px,11vw,108px);line-height:.9;color:var(--ink)}
.wil svg{width:100%;height:auto;background:var(--step)}
.wil svg .land{fill:color-mix(in oklab,var(--ink-0) 10%,transparent)}
.wil svg .w{fill:color-mix(in oklab,var(--ink) 28%,transparent)}
.wil svg .r{fill:var(--ink)}
.wil .note{font-size:var(--s-small);color:var(--muted);max-width:60ch}
@media (min-width:900px){.wil{grid-template-columns:1fr 1.2fr;align-items:end;gap:56px}}
.t-tanah #wilayah,.t-pesisir #wilayah{background:var(--step);padding:var(--gap) 0;margin-top:var(--gap)}
.t-tanah #wilayah svg,.t-pesisir #wilayah svg{background:var(--tint)}

/* kampus */
.t-kampus{--display:"Schibsted Grotesk",var(--text);--dw:800;--dt:-.05em}
.t-kampus .hero{background:var(--field);color:var(--on);min-height:min(70svh,660px);display:flex}
.t-kampus .hero .wrap{display:flex;flex-direction:column;justify-content:flex-end;padding-top:36px;padding-bottom:36px;gap:18px}
.t-kampus .hero h1{font-family:var(--display);font-weight:800;letter-spacing:-.06em;line-height:.84;margin-left:-.03em}
.t-kampus .hero .full{color:var(--on);margin-top:.12em;font-size:clamp(22px,4.4vw,40px);font-weight:600;letter-spacing:-.02em;line-height:1.12;max-width:24ch}
.t-kampus .hero .kind{font-size:16px;font-weight:600;color:color-mix(in oklab,var(--on) 88%,transparent)}
.t-kampus #publikasi{background:var(--step);padding:var(--gap) 0;margin-top:var(--gap)}

/* gereja */
.t-gereja{--display:"Cormorant Garamond","Cormorant Fallback",Georgia,serif;--dw:600;--dt:-.01em}
.t-gereja .hero{padding:40px 0 12px;text-align:center}
.t-gereja .arch{width:min(58vw,300px);aspect-ratio:3/4;margin:0 auto 32px;border-radius:999px 999px 0 0;background:var(--field);position:relative;overflow:hidden}
.t-gereja .arch img{width:100%;height:100%;object-fit:cover;display:block}
.t-gereja .arch::before,.t-gereja .arch::after{content:"";position:absolute;background:var(--tint);pointer-events:none}
.t-gereja .arch::before{left:calc(50% - 3px);top:0;bottom:0;width:6px}
.t-gereja .arch::after{left:0;right:0;top:44%;height:6px}
@media (prefers-color-scheme:dark){.t-gereja .arch{background:var(--ink)}}
.t-gereja .hero h1{font-family:var(--display);font-weight:600;line-height:1;letter-spacing:-.01em;max-width:16ch;margin:0 auto;color:var(--ink-0)}
.t-gereja .hero .kind{margin:14px 0 26px;font-weight:600;color:var(--muted)}

/* bahasa */
.t-bahasa{--display:"Literata","Literata Fallback",Georgia,serif;--dw:600;--dt:-.02em}
.t-bahasa .hero{padding:36px 0 0}
.t-bahasa .spec{display:grid;gap:10px;color:var(--ink)}
.t-bahasa .spec .w{font-family:var(--display);font-weight:600;font-size:clamp(68px,24vw,220px);line-height:.88;letter-spacing:-.04em;overflow-wrap:anywhere}
.t-bahasa .spec .m{font-size:var(--s-lead);font-weight:500;color:var(--ink-0);max-width:34ch}
.t-bahasa .spec .abc{font-family:var(--display);font-size:22px;letter-spacing:0;word-spacing:.25em;color:var(--muted);overflow-wrap:anywhere}
.t-bahasa .hero h1{font-family:var(--display);font-weight:600;letter-spacing:-.02em;line-height:1;margin-top:40px;font-size:clamp(34px,8vw,72px);max-width:18ch}
.t-bahasa .hero .kind{margin:12px 0 22px;font-weight:600;color:var(--muted)}

/* Kartu Tautan & Aksi zero-JS bento block + multi-page nav */
.bento-links{list-style:none;padding:0;margin:0;display:grid;gap:12px;grid-template-columns:1fr}
@media (min-width:680px){.bento-links{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.bento-card.primary{grid-column:span 2}}
.bento-card a{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:18px 20px;border-radius:16px;text-decoration:none;background:var(--step);color:var(--ink-0);border:1px solid color-mix(in oklab,var(--ink-0) 10%,transparent);transition:border-color 160ms ease}
.bento-card a:hover{border-color:color-mix(in oklab,var(--ink-0) 28%,transparent)}
.bento-card.primary a{background:var(--field);color:var(--on);border-color:transparent}
.bento-card.primary a:hover{opacity:.94}
.bento-card .bt-copy{display:grid;gap:4px;min-width:0}
.bento-card strong{font-size:16px;font-weight:700;line-height:1.3}
.bento-card .bt-note{font-size:14px;opacity:.82;line-height:1.4}
.bento-card .i{flex:none;width:18px;height:18px}
.subpages{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.subpages a{display:inline-flex;align-items:center;padding:5px 12px;border-radius:999px;font-size:13.5px;font-weight:600;text-decoration:none;color:var(--ink-0);border:1px solid color-mix(in oklab,var(--ink-0) 12%,transparent)}
.subpages a[aria-current="page"]{background:var(--ink-0);color:var(--tint);border-color:transparent}
.lang-switch{display:inline-flex;align-items:center;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:700;text-decoration:none;border:1px solid color-mix(in oklab,var(--ink-0) 18%,transparent);color:var(--ink-0)}
.subhead{padding:36px 0 8px}
.subhead h1{font-family:var(--display,var(--text));font-weight:800;font-size:clamp(32px,6vw,56px);letter-spacing:-.03em;line-height:1.05;margin:0}
.subhead p{margin:10px 0 0;color:var(--muted);max-width:56ch}

@media print{.bar,.head nav,.subpages,.lang-switch{display:none}.btn{border:1px solid currentColor}}
${EM_LADDER_CSS}
`

/** A short content hash, so each deploy's stylesheet is a new address. */
export const SITUS_STYLE_VERSION = (() => {
  let h = 5381
  for (let i = 0; i < SITUS_CSS.length; i++) h = ((h << 5) + h + SITUS_CSS.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
})()
