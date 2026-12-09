#!/usr/bin/env node
/* scripts/purge-pc-css.mjs — làm phẳng SCSS, purge selector, bỏ @media vô nghiệm & prefix cũ, CleanCSS L2 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import postcssNested from 'postcss-nested';
import selectorParser from 'postcss-selector-parser';
import CleanCSS from 'clean-css';

const ROOTS = ['layouts', 'templates', 'snippets', 'assets'];
const EXT = /\.(bwt|js|mjs|html|liquid)$/i;
const SKIP_ASSET = new RegExp(
  '^(pc-ui\\.css|pc-page-[a-z-]+\\.css|jquery|swiper\\.js|lazy\\.js|'
  + 'sweetalert|bootstrap-datepicker|tabletop|skin-(onnx|cv|liqa|mst|deid))',
  'i'
);
const SWIPER_SAFE = new RegExp(
  '^swiper-(?:container|wrapper|slide|pagination|button|initialized|horizontal|'
  + 'autoheight|no-swiping|notification)'
  + '(?:$|-(?!3d|cube|flip|coverflow|vertical|fade|multirow|scrollbar|zoom|lazy|parallax))'
);
const MODAL_SAFE = new RegExp('^modal(?:$|-(?:open|backdrop|content|body|live|coupon))');
const SAFELIST = [
  SWIPER_SAFE, /^swiper$/, /^lazy/, /^loaded$/, /^loading$/, /^error$/, /^fancybox/, /^lg-/, /^mfp-/,
  /^datepicker/, /^ab-most-view/, /^most-view-module/, /^sapo/, /^bizweb/, /^pagination/,
  /^page-item/, /^page-link/, /^pagenav/, MODAL_SAFE, /^modalcoupon/, /^fade$/, /^show$/, /^in$/,
  /^collapse/, /^collapsing$/, /^open$/, /^active$/, /^disabled$/, /^selected$/, /^is-/, /^has-/,
  /^js-/, /^no-/, /^was-validated$/, /^invalid/, /^valid/, /^checked$/, /^focus/, /^hover/, /^arrow$/,
  /^product-review/, /^review/, /^rating/, /^star/, /^ProductReviews/i, /^bpr-/, /^afw/,
  /^opacity_menu$/, /^body_/, /^noscroll$/, /^clearfix$/, /^sr-only$/, /^hidden$/, /^visible$/,
  /^invisible$/, /^current$/, /^actimenucol$/, /^hSticky$/, /^header-transparent$/, /^mb-compact$/,
  /^goog-/, /^skiptranslate$/, /^awe-popup$/, /^cart_btn-close$/,
];
const NOISY_DYN = /^(bg-|text-|border-|col-|btn-|nav-|tab-|item-|icon-|product-|data-|aria-|http|src-|dl-)/;
const LIQ_COMMENT = new RegExp('\\{%-?\\s*comment\\s*-?%\\}[\\s\\S]*?\\{%-?\\s*endcomment\\s*-?%\\}', 'g');
const HTML_COMMENT = new RegExp('<!--[\\s\\S]*?-->', 'g');
const LIQ_TAG = new RegExp('\\{\\{[\\s\\S]*?\\}\\}|\\{%[\\s\\S]*?%\\}', 'g');
const ATTR_DQ = /\b(?:class|className|id)\s*=\s*"([^"]+)"/g;
const ATTR_SQ = /\b(?:class|className|id)\s*=\s*'([^']+)'/g;
const WORD_RE = /-?[A-Za-z_][\w-]*/g;
const DYN_LIQ_RE = new RegExp('([A-Za-z_][\\w-]*[-_])(?=\\{\\{|\\{%|\\$\\{)', 'g');
const LIQ_ASSIGN = new RegExp('\\{%-?\\s*assign\\s+[\\w]+\\s*=\\s*[\'"]([^\'"]+)[\'"]', 'g');
const LIQ_FORM = new RegExp('\\{%-?\\s*form\\s+[\'"]([A-Za-z_][\\w-]*)[\'"]', 'g');
const CLASSLIST_RE = /classList\.(?:add|remove|toggle|contains)\(([^)]+)\)/g;
const CLASSNAME_RE = new RegExp('\\.className\\s*(?:\\+|=)\\s*([^;\\n]+)', 'g');
const DOM_QUERY_RE = new RegExp(
  '(?:querySelector(?:All)?|closest|matches|\\$|addClass|removeClass|'
  + 'toggleClass|hasClass|find|getElementById)\\(\\s*[\'"`]([^\'"`]+)[\'"`]',
  'g'
);
const JQ_ON_RE = /\.on\(\s*['"][^'"]+['"]\s*,\s*['"`]([^'"`]+)['"`]/g;
const ESC_CLASS_RE = new RegExp('class\\s*=\\s*\\\\?["\']([^"\'\\\\]+)\\\\?["\']', 'g');
const CONCAT_CLASS_RE = /class\s*=\s*["'][^"']*\b([A-Za-z_][\w-]*[-_])['"]\s*\+/g;
const OBSOLETE_PROP = new RegExp(
  '^(?:-o-|-ms-(?!filter)|-moz-(?!appearance|focus-inner|osx-font-smoothing)|-webkit-(?:transition|'
  + 'transform|animation|border-radius|box-shadow|box-sizing|flex|justify-content|align-|order|calc|column))',
  'i'
);
const OBSOLETE_VAL = /^(?:-webkit-box|-ms-flexbox|-webkit-inline-box|-ms-inline-flexbox)$/;

const walk = (dir, out) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (EXT.test(e.name) && !SKIP_ASSET.test(e.name)) out.push(p);
  }
};

export function collectTokens(scanRoots = ROOTS) {
  const files = [];
  for (const r of scanRoots) {
    if (fs.existsSync(r) && fs.statSync(r).isFile()) files.push(r);
    else walk(r, files);
  }
  const tokens = new Set();
  const dynPrefixes = new Set();
  const addWords = (s, re = WORD_RE, grp = 0) => { for (const w of s.matchAll(re)) tokens.add(w[grp]); };

  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8').replace(LIQ_COMMENT, ' ').replace(HTML_COMMENT, ' ');
    for (const re of [ATTR_DQ, ATTR_SQ]) {
      for (const m of txt.matchAll(re)) {
        addWords(m[1].replace(LIQ_TAG, ' '));
        for (const d of m[1].matchAll(DYN_LIQ_RE)) dynPrefixes.add(d[1]);
        for (const liq of m[1].matchAll(LIQ_TAG)) {
          for (const q of liq[0].matchAll(/['"]([^'"]+)['"]/g)) addWords(q[1]);
        }
      }
    }
    for (const m of txt.matchAll(LIQ_ASSIGN)) addWords(m[1]);
    for (const m of txt.matchAll(LIQ_FORM)) tokens.add(m[1]);
    for (const m of txt.matchAll(CLASSLIST_RE)) addWords(m[1], /['"]([A-Za-z_][\w-]*)['"]/g, 1);
    for (const m of txt.matchAll(CLASSNAME_RE)) {
      for (const q of m[1].matchAll(/['"`]([^'"`]+)['"`]/g)) addWords(q[1]);
    }
    for (const m of txt.matchAll(DOM_QUERY_RE)) addWords(m[1], /[.#]?([A-Za-z_][\w-]*)/g, 1);
    for (const m of txt.matchAll(JQ_ON_RE)) addWords(m[1], /[.#]([A-Za-z_][\w-]*)/g, 1);
    for (const m of txt.matchAll(ESC_CLASS_RE)) addWords(m[1], /[A-Za-z_][\w-]*/g, 0);
    for (const m of txt.matchAll(CONCAT_CLASS_RE)) dynPrefixes.add(m[1]);
  }
  const cleanDyn = [...dynPrefixes].filter((p) => p.length >= 4 && !NOISY_DYN.test(p));
  return { files, tokens, dynPrefixes: cleanDyn };
}

export function purgeAndOptimizeCss(css, tokenSet) {
  const { tokens, dynPrefixes } = tokenSet;
  const known = (n) => tokens.has(n) || dynPrefixes.some((p) => n.startsWith(p)) || SAFELIST.some((r) => r.test(n));
  const special = (name) => /[:[\]\/%!.@()]/.test(name);
  const flat = postcss([postcssNested()]).process(css, { from: undefined }).css;
  const root = postcss.parse(flat);
  let removedSel = 0;

  const processor = selectorParser((sels) => {
    sels.each((sel) => {
      let ok = true;
      sel.walk((n) => {
        let q = n.parent;
        while (q && q.type !== 'selector') q = q.parent;
        if (q && q !== sel) return;
        if ((n.type === 'class' || n.type === 'id') && !special(n.value) && !known(n.value)) ok = false;
      });
      if (!ok) { removedSel++; sel.remove(); }
    });
  });

  root.walkRules((rule) => {
    let p = rule.parent;
    while (p && p.type !== 'root') {
      if (p.type === 'atrule' && /keyframes|font-face|page/i.test(p.name)) return;
      p = p.parent;
    }
    if (!/[.#]/.test(rule.selector)) return;
    try { rule.selector = processor.processSync(rule.selector); } catch { return; }
    if (!rule.selector.trim()) rule.remove();
  });

  root.walkAtRules('media', (a) => {
    const mins = [...a.params.matchAll(/min-width\s*:\s*(\d+)px/g)].map((m) => +m[1]);
    const maxs = [...a.params.matchAll(/max-width\s*:\s*(\d+)px/g)].map((m) => +m[1]);
    if (mins.length && maxs.length && Math.max(...mins) > Math.min(...maxs)) a.remove();
  });
  root.walkDecls((d) => {
    if (OBSOLETE_PROP.test(d.prop) || (d.prop === 'display' && OBSOLETE_VAL.test(d.value))) d.remove();
  });

  let again = true;
  while (again) {
    again = false;
    root.walkRules((r) => { if (r.nodes && r.nodes.length === 0) { r.remove(); again = true; } });
    root.walkAtRules((a) => {
      if (/^(media|supports|layer|container)$/i.test(a.name) && a.nodes && a.nodes.length === 0) {
        a.remove();
        again = true;
      }
    });
  }

  const purged = root.toString();
  const min = new CleanCSS({
    level: {
      1: { all: true },
      2: {
        restructureRules: false, mergeAdjacentRules: true, mergeIntoShorthands: true, mergeMedia: true,
        mergeNonAdjacentRules: false, mergeSemantically: false, overrideProperties: true, removeEmpty: true,
        reduceNonAdjacentRules: true, removeDuplicateFontRules: true, removeDuplicateMediaBlocks: true,
        removeDuplicateRules: true, removeUnusedAtRules: false,
      },
    },
  }).minify(purged);
  const out = min.errors.length === 0 && min.styles ? min.styles : purged;
  return { out, removedSel };
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirect) {
  const file = process.argv.find((a, i) => i >= 2 && !a.startsWith('--')) || 'assets/pc-ui.css';
  const raw = fs.readFileSync(file, 'utf8');
  const before = Buffer.byteLength(raw);
  const tokenSet = collectTokens();
  const { out, removedSel } = purgeAndOptimizeCss(raw, tokenSet);
  fs.writeFileSync(file, out);
  const after = Buffer.byteLength(out);
  const pct = (100 - (after / before) * 100).toFixed(1);
  console.log(
    `purge-pc-css: ${(before / 1024).toFixed(0)} KB → ${(after / 1024).toFixed(0)} KB `
    + `(-${pct}%), gỡ ${removedSel} selector; quét ${tokenSet.files.length} file, ${tokenSet.tokens.size} token.`
  );
}
