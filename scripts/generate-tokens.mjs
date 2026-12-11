#!/usr/bin/env node
/**
 * Single-source token generator for Argus Unified Architecture.
 * Reads design-tokens/argus-tokens.json and emits:
 *   - unification/generated/ArgusTokens.swift
 *   - unification/generated/ArgusTokens.kt
 *   - smart-tv/shared/argus-tokens.css
 *   - smart-tv/shared/argus-tokens.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const tokensPath = path.join(root, 'design-tokens', 'argus-tokens.json');
const tokens = JSON.parse(fs.readFileSync(tokensPath, 'utf8'));

function toKebab(str) {
  return str.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function hexToKotlinColor(hex) {
  const clean = hex.replace('#', '');
  if (clean.length === 6) return `Color(0xFF${clean.toUpperCase()})`;
  if (clean.length === 8) {
    // RRGGBBAA -> AARRGGBB
    const rgb = clean.slice(0, 6);
    const aa = clean.slice(6, 8);
    return `Color(0x${aa.toUpperCase()}${rgb.toUpperCase()})`;
  }
  return `Color(0xFFFFFFFF)`;
}

function hexToSwiftInit(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const a = clean.length === 8 ? parseInt(clean.slice(6, 8), 16) / 255 : 1.0;
  return `Color(.sRGB, red: ${r.toFixed(4)}, green: ${g.toFixed(4)}, blue: ${b.toFixed(4)}, opacity: ${a.toFixed(4)})`;
}

// 1. Swift Tokens
const swiftLines = [
  '// AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY',
  'import SwiftUI',
  '',
  'public enum ArgusGeneratedTokens {',
  `  public static let version = "${tokens.version}"`,
  '  public enum Colors {'
];
for (const [k, v] of Object.entries(tokens.colors)) {
  swiftLines.push(`    public static let ${k} = ${hexToSwiftInit(v)}`);
}
swiftLines.push('  }', '  public enum SafeAreas {');
for (const [k, v] of Object.entries(tokens.safeAreas)) {
  swiftLines.push(`    public static let ${k}: CGFloat = ${v}`);
}
swiftLines.push('  }', '  public enum Layout {');
for (const [k, v] of Object.entries(tokens.layout)) {
  swiftLines.push(`    public static let ${k}: CGFloat = ${v}`);
}
swiftLines.push('  }', '  public enum Motion {');
swiftLines.push(`    public static let instantSeconds: Double = ${tokens.motion.instantMs / 1000}`);
swiftLines.push(`    public static let fastSeconds: Double = ${tokens.motion.fastMs / 1000}`);
swiftLines.push(`    public static let normalSeconds: Double = ${tokens.motion.normalMs / 1000}`);
swiftLines.push(`    public static let slowSeconds: Double = ${tokens.motion.slowMs / 1000}`);
swiftLines.push('  }', '}');

// 2. Kotlin Tokens
const ktLines = [
  '// AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY',
  'package app.argus.unification.tokens',
  '',
  'import androidx.compose.ui.graphics.Color',
  'import androidx.compose.ui.unit.dp',
  'import androidx.compose.ui.unit.sp',
  '',
  'object ArgusGeneratedTokens {',
  `    const val VERSION = "${tokens.version}"`,
  '    object Colors {'
];
for (const [k, v] of Object.entries(tokens.colors)) {
  ktLines.push(`        val ${k} = ${hexToKotlinColor(v)}`);
}
ktLines.push('    }', '    object SafeAreas {');
for (const [k, v] of Object.entries(tokens.safeAreas)) {
  const unit = k.toLowerCase().includes('percent') ? '' : '.dp';
  ktLines.push(`        val ${k} = ${v}${unit}`);
}
ktLines.push('    }', '    object Layout {');
for (const [k, v] of Object.entries(tokens.layout)) {
  const isFloat = k.includes('Ratio') || k.includes('Scale');
  ktLines.push(`        val ${k} = ${v}${isFloat ? 'f' : '.dp'}`);
}
ktLines.push('    }', '    object Typography {');
for (const [k, v] of Object.entries(tokens.typography)) {
  ktLines.push(`        val ${k}Touch = ${v.touch}.sp`);
  ktLines.push(`        val ${k}Expanded = ${v.expanded}.sp`);
  ktLines.push(`        val ${k}Tv = ${v.tv}.sp`);
}
ktLines.push('    }', '}');

// 3. CSS Tokens
const cssLines = [
  '/* AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY */',
  ':root {'
];
for (const [k, v] of Object.entries(tokens.colors)) {
  cssLines.push(`  --argus-${toKebab(k)}: ${v};`);
}
cssLines.push(
  `  --argus-tv-safe-v: ${tokens.safeAreas.webTvVerticalPx}px;`,
  `  --argus-tv-safe-h: ${tokens.safeAreas.webTvHorizontalPx}px;`,
  `  --argus-tv-body-size: ${tokens.typography.bodyPrimary.tv}px;`,
  `  --argus-tv-title-size: ${tokens.typography.titleSection.tv}px;`,
  `  --argus-tv-hero-size: ${tokens.typography.displayHero.tv}px;`,
  `  --argus-tv-card-radius: ${tokens.layout.posterCornerRadiusTV}px;`,
  `  --argus-tv-glass-radius: ${tokens.layout.glassCornerRadius}px;`,
  `  --argus-tv-hero-height: ${tokens.layout.heroHeightTV}px;`,
  `  --argus-tv-focus-scale: ${tokens.layout.tvFocusScale};`,
  `  --argus-motion-fast: ${tokens.motion.fastMs}ms;`,
  `  --argus-motion-normal: ${tokens.motion.normalMs}ms;`,
  `  --argus-motion-easing: ${tokens.motion.easing};`,
  '}'
);

// 4. JS Tokens
const jsLines = [
  '// AUTO-GENERATED from design-tokens/argus-tokens.json — DO NOT EDIT MANUALLY',
  `export const ARGUS_TOKENS = ${JSON.stringify(tokens, null, 2)};`,
  'if (typeof window !== "undefined") { window.ARGUS_TOKENS = ARGUS_TOKENS; }'
];

const genDir = path.join(root, 'unification', 'generated');
fs.mkdirSync(genDir, { recursive: true });
fs.writeFileSync(path.join(genDir, 'ArgusTokens.swift'), swiftLines.join('\n') + '\n');
fs.writeFileSync(path.join(genDir, 'ArgusTokens.kt'), ktLines.join('\n') + '\n');
fs.writeFileSync(path.join(root, 'smart-tv', 'shared', 'argus-tokens.css'), cssLines.join('\n') + '\n');
fs.writeFileSync(path.join(root, 'smart-tv', 'shared', 'argus-tokens.js'), jsLines.join('\n') + '\n');

console.log('Generated Swift, Kotlin, CSS, and JS tokens from argus-tokens.json v' + tokens.version);
