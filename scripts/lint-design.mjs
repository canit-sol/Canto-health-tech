#!/usr/bin/env node
/**
 * CANTO Design System Regression Linter (`npm run lint:design`)
 *
 * Enforces the Navy & White + DM Sans design system across `src/` and `index.html`:
 * 1. Fails if any forbidden colour Tailwind class exists (`teal-*`, `emerald-*`, `cyan-*`,
 *    `mint-*`, `cream-*`, `stone-*`, `canto-*`, `bg-amber-50/100`, `brand-teal*`, `brand-softTint`).
 * 2. Fails if any hardcoded hex or rgb/rgba color literal appears in `src/` outside token files.
 * 3. Fails if any forbidden teal/mint/beige hex or legacy token name exists even inside token files.
 * 4. Fails if any font override (`font-display`, `font-serif`, `font-mono`, `font-[...]`,
 *    inline `fontFamily`, or non-DM-Sans webfont names like `Freeman` or `Geist`) appears.
 */

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ROOT = process.cwd();

const TOKEN_FILES = new Set([
  'tailwind.config.js',
  'src/index.css',
  'src/components/design-system/tokens.ts',
]);

// Files scanned for all rules
function walkSrc(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSrc(full));
    } else if (/\.(tsx|ts|jsx|js|css|html)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const FORBIDDEN_TW_CLASSES =
  /\b(?:[a-z0-9-]+:)*(?:bg|text|border|ring|from|to|via|fill|stroke|divide|outline|placeholder|decoration|accent|shadow|caret)-(?:teal|emerald|cyan|mint|cream|stone|canto)(?:-[a-zA-Z0-9_./-]+)?\b|\b(?:[a-z0-9-]+:)*(?:bg|from|to|via)-amber-(?:50|100)(?:\/[0-9]+)?\b|\b(?:[a-z0-9-]+:)*(?:bg|text|border|ring)-(?:cream|canto)\b|\bbrand-teal\w*|\bbrand-softTint\b|\bcanto-(?:card|input)\b/g;

// Any 3-, 4-, 6-, or 8-digit hex literal inside Tailwind brackets, strings, or CSS
const HEX_COLOR_RE = /(?<![a-zA-Z0-9_])#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?(?:[0-9a-fA-F]{2})?\b/g;

const RGB_COLOR_RE = /(?<![a-zA-Z])rgba?\(\s*\d+/gi;

const FORBIDDEN_HEX_ANYWHERE =
  /#(?:faf7f2|fdfcfa|f2ece2|e5ddd0|e6dfd5|efe9e0|f5f1ea|0f766e|0d9488|0d817c|0b6e6a|0f6b5e|0d5b50|193638|134237|0c1f1d|e2f6ef|c8efe3|9cdaca|1d5e4f|e6f3f2|d5ebe8|ccdcda|667a7b|f8fafa|f1f5f5|9fb5b4|f0fdfa|14b8a6|2dd4bf|99f6e4|ccfbf1|10b981|059669|047857|065f46|d1fae5|a7f3d0|ecfdf5|8c857b|cfc7ba|ede6da|f6f1e9|d8cfc2|f2fbf8)\b/gi;

const FORBIDDEN_FONT_CLASSES =
  /\bfont-(?:display|serif|mono)\b|\bfont-\[[^\]]+\]/g;

const FORBIDDEN_INLINE_FONT = /\bfontFamily\b/g;

const FORBIDDEN_FONT_NAMES = /\b(?:Freeman|Geist|Playfair|Cormorant|Merriweather)\b/gi;

const FORBIDDEN_LEGACY_TOKEN_KEYS =
  /\b(?:cream|mint|canto)\s*:\s*\{|--bg-cream|--mint-surface|--mint-raised|--font-display|--font-mono/g;

// Strip single-line // comments and /* */ block comments only for non-URL matches when scanning hexes?
// No: keep it strict! Only skip URL fragment identifiers like `href="#section"` or `id` hashes:
// HEX_COLOR_RE matches 3/6/8 hex digits, so avoid false positives on pure anchor links like href="#abc" by checking context.
function findMatchesWithLine(content, regex) {
  const hits = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    regex.lastIndex = 0;
    let m;
    while ((m = regex.exec(line)) !== null) {
      hits.push({ line: i + 1, match: m[0], text: line.trim().slice(0, 120) });
    }
  }
  return hits;
}

const filesToCheck = [
  path.join(ROOT, 'index.html'),
  path.join(ROOT, 'tailwind.config.js'),
  ...walkSrc(path.join(ROOT, 'src')),
];

const violations = [];

for (const absPath of filesToCheck) {
  if (!fs.existsSync(absPath)) continue;
  const relPath = path.relative(ROOT, absPath).replace(/\\/g, '/');
  const content = fs.readFileSync(absPath, 'utf8');
  const isTokenFile = TOKEN_FILES.has(relPath);

  // 1. Forbidden Tailwind classes (everywhere)
  for (const hit of findMatchesWithLine(content, FORBIDDEN_TW_CLASSES)) {
    violations.push({ file: relPath, line: hit.line, rule: 'forbidden-tailwind-colour', match: hit.match });
  }

  // 2. Forbidden teal/mint/beige hexes even in token files
  for (const hit of findMatchesWithLine(content, FORBIDDEN_HEX_ANYWHERE)) {
    violations.push({ file: relPath, line: hit.line, rule: 'forbidden-teal-mint-beige-hex', match: hit.match });
  }

  // 3. Forbidden legacy token definitions in token files
  if (isTokenFile) {
    for (const hit of findMatchesWithLine(content, FORBIDDEN_LEGACY_TOKEN_KEYS)) {
      violations.push({ file: relPath, line: hit.line, rule: 'forbidden-legacy-token', match: hit.match });
    }
  }

  // 4. Hardcoded hex & rgb literals outside token files
  if (!isTokenFile) {
    for (const hit of findMatchesWithLine(content, HEX_COLOR_RE)) {
      // Ignore anchor href="#..." unless it's inside className/style/color prop
      if (/href=["']#[0-9a-fA-F]{3,6}["']/.test(hit.text)) continue;
      violations.push({ file: relPath, line: hit.line, rule: 'hardcoded-hex-outside-tokens', match: hit.match });
    }
    for (const hit of findMatchesWithLine(content, RGB_COLOR_RE)) {
      violations.push({ file: relPath, line: hit.line, rule: 'hardcoded-rgb-outside-tokens', match: hit.match });
    }
  }

  // 5. Font overrides & forbidden font names (everywhere; inline fontFamily outside token files)
  for (const hit of findMatchesWithLine(content, FORBIDDEN_FONT_CLASSES)) {
    violations.push({ file: relPath, line: hit.line, rule: 'forbidden-font-override', match: hit.match });
  }
  if (!isTokenFile) {
    for (const hit of findMatchesWithLine(content, FORBIDDEN_INLINE_FONT)) {
      violations.push({ file: relPath, line: hit.line, rule: 'forbidden-font-override', match: hit.match });
    }
  }
  for (const hit of findMatchesWithLine(content, FORBIDDEN_FONT_NAMES)) {
    violations.push({ file: relPath, line: hit.line, rule: 'forbidden-font-name', match: hit.match });
  }
}

if (violations.length > 0) {
  const byRule = {};
  for (const v of violations) {
    byRule[v.rule] = (byRule[v.rule] || 0) + 1;
  }
  console.error(`\n[lint:design] FAILED with ${violations.length} violation(s):`);
  for (const [rule, count] of Object.entries(byRule)) {
    console.error(`  - ${rule}: ${count}`);
  }
  console.error('\nFirst 40 violations:');
  for (const v of violations.slice(0, 40)) {
    console.error(`  ${v.file}:${v.line} [${v.rule}] -> ${v.match}`);
  }
  if (violations.length > 40) {
    console.error(`  ... and ${violations.length - 40} more.`);
  }
  process.exit(1);
}

console.log(`[lint:design] PASS — 0 forbidden colour classes, 0 hardcoded hex/rgb outside token files, 0 font overrides across ${filesToCheck.length} files.`);
