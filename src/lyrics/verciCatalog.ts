import type { LyricsFont, LyricsStyle, RimPalette, Track } from '../types';
import { rgbToHsv } from '../rim/dominantColors';

export type LyricsStyleFamily = 'editorial' | 'kinetic' | 'motion' | 'native';

export interface VerciStyleMeta {
  id: LyricsStyle;
  label: string;
  family: LyricsStyleFamily;
  familyLabel: string;
  macOnly: boolean;
  usesNativeColors: boolean;
  blurb: string;
  palette: [string, string, string, string];
}

/**
 * Complete catalog of Verci 2.0 styles:
 * - 10 cross-platform styles (macOS & Windows)
 * - 2 macOS-exclusive Native Design styles (Money, Notifications)
 */
export const VERCI_STYLES: readonly VerciStyleMeta[] = [
  // Family 0: Aesthetic & Cinema (TV-OS Signatures)
  {
    id: 'karaoke_glass',
    label: 'Apple Glass',
    family: 'editorial',
    familyLabel: 'Aesthetic & Cinema',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'Spatial Apple Music lyrics with focal depth blur and live word sweep.',
    palette: ['#090B14', '#162038', '#3B82F6', '#F8FAFC'],
  },
  {
    id: 'cinema_sub',
    label: 'Cinema',
    family: 'editorial',
    familyLabel: 'Aesthetic & Cinema',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'Widescreen editorial subtitles with soft glow and lyric progress rule.',
    palette: ['#0D0B0A', '#261D19', '#C9A27E', '#FAF6F0'],
  },
  {
    id: 'liquid_glow',
    label: 'Neon Aura',
    family: 'editorial',
    familyLabel: 'Aesthetic & Cinema',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'Dual-tone album gradient typography with ethereal bloom and word flare.',
    palette: ['#0B0719', '#2E1357', '#FF3E8A', '#38D9FF'],
  },
  {
    id: 'vinyl_sleeve',
    label: 'Vinyl Card',
    family: 'editorial',
    familyLabel: 'Aesthetic & Cinema',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'Floating frosted glass lyric card with a spinning vinyl indicator.',
    palette: ['#0E0E13', '#23232F', '#A78BFA', '#F4F4F8'],
  },

  // Family 1: Kinetic type (Mac & Windows)
  {
    id: 'ship',
    label: 'Drift 3D',
    family: 'kinetic',
    familyLabel: 'Kinetic type',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'Words land one by one on a wall that drifts in 3D.',
    palette: ['#0A1B33', '#123C63', '#2A6C93', '#D9783F'],
  },
  {
    id: 'fisheye',
    label: 'Lens Pop',
    family: 'kinetic',
    familyLabel: 'Kinetic type',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'A tight stack of three words, bulging through a lens.',
    palette: ['#24093A', '#5E1A68', '#B8326F', '#EE8A58'],
  },
  {
    id: 'visual',
    label: 'Iconic',
    family: 'kinetic',
    familyLabel: 'Kinetic type',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'A centred stack, with an icon for every word that has one.',
    palette: ['#062B27', '#0E6253', '#2C9C80', '#E3BE62'],
  },
  {
    id: 'fisheye_visual',
    label: 'Lens Iconic',
    family: 'kinetic',
    familyLabel: 'Kinetic type',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'Lens Pop, with icons beside the words that have one.',
    palette: ['#280D2C', '#732145', '#CF504B', '#EDB37C'],
  },

  // Family 2: Motion scenes (Mac & Windows)
  {
    id: 'codestyle',
    label: 'Terminal',
    family: 'motion',
    familyLabel: 'Motion scenes',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'The lyric typed out as code, under a blinking red cursor.',
    palette: ['#0B0F16', '#151A2D', '#1E3759', '#A83329'],
  },
  {
    id: 'codestyle_visual',
    label: 'Terminal Icons',
    family: 'motion',
    familyLabel: 'Motion scenes',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'Terminal code layout with icons beside matching words.',
    palette: ['#0D0E19', '#211A42', '#472C7C', '#B84166'],
  },
  {
    id: 'branches',
    label: 'Bloom',
    family: 'motion',
    familyLabel: 'Motion scenes',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'A branch draws itself, and each word lights a node on it.',
    palette: ['#03130E', '#0A382A', '#126646', '#74C883'],
  },
  {
    id: 'web',
    label: 'Silk Web',
    family: 'motion',
    familyLabel: 'Motion scenes',
    macOnly: false,
    usesNativeColors: false,
    blurb: "Each line spun into a spider's web, a strand for every word.",
    palette: ['#130904', '#451D0D', '#97441B', '#E99E55'],
  },
  {
    id: 'constellation',
    label: 'Starlight',
    family: 'motion',
    familyLabel: 'Motion scenes',
    macOnly: false,
    usesNativeColors: false,
    blurb: 'Each line traced as a constellation, star by star.',
    palette: ['#040518', '#0E103B', '#292872', '#8775B9'],
  },

  // Family 3: iOS Screens (Mac has all 3, Windows has iMessage)
  {
    id: 'native_messages',
    label: 'iMessage',
    family: 'native',
    familyLabel: 'iOS Screens',
    macOnly: false,
    usesNativeColors: true,
    blurb: 'The song as a Messages thread, a bubble for every line.',
    palette: ['#08172E', '#0E3870', '#2876D2', '#96C6F4'],
  },
  {
    id: 'native_money',
    label: 'Apple Cash',
    family: 'native',
    familyLabel: 'iOS Screens',
    macOnly: true,
    usesNativeColors: true,
    blurb: 'The song as a run of payments, one for every line.',
    palette: ['#05150C', '#0E381F', '#1C8344', '#BDD65F'],
  },
  {
    id: 'native_notifications',
    label: 'Lock Screen',
    family: 'native',
    familyLabel: 'iOS Screens',
    macOnly: true,
    usesNativeColors: true,
    blurb: 'Lines arrive as lock-screen notifications, stacks and widgets.',
    palette: ['#180F30', '#452771', '#B54F72', '#ECA962'],
  },
] as const;

export const VERCI_STYLE_MAP: Record<LyricsStyle, VerciStyleMeta> = VERCI_STYLES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<LyricsStyle, VerciStyleMeta>
);

export const VERCI_STYLE_LABELS: Record<LyricsStyle, string> = VERCI_STYLES.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<LyricsStyle, string>
);

/** Styles that can show the next lines under the current one, for singing along. */
export const FUTURE_LYRICS_STYLES: readonly LyricsStyle[] = [
  'karaoke_glass',
  'cinema_sub',
  'liquid_glow',
  'native_messages',
  'native_money',
  'native_notifications',
];

const FUTURE_LYRICS_FALLBACK: Record<LyricsStyleFamily, LyricsStyle> = {
  editorial: 'karaoke_glass',
  kinetic: 'liquid_glow',
  motion: 'cinema_sub',
  native: 'native_messages',
};

/** Keeps a style that supports future lyrics, or returns the closest one that does. */
export function toFutureLyricsStyle(style: LyricsStyle): LyricsStyle {
  return FUTURE_LYRICS_STYLES.includes(style)
    ? style
    : FUTURE_LYRICS_FALLBACK[VERCI_STYLE_MAP[style].family];
}

/**
 * Verci's 7 typefaces (macOS names paired with Windows / cross-platform fallback stacks).
 */
export const LYRICS_FONTS: ReadonlyArray<{
  id: LyricsFont;
  label: string;
  stack: string;
}> = [
  {
    id: 'sf_pro',
    label: 'SF Pro',
    stack: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Inter, sans-serif",
  },
  {
    id: 'sf_rounded',
    label: 'SF Rounded',
    stack: "'SF Pro Rounded', ui-rounded, 'Nunito', 'Segoe UI', system-ui, sans-serif",
  },
  {
    id: 'new_york',
    label: 'New York',
    stack: "'New York', ui-serif, Georgia, 'Cambria', 'Times New Roman', serif",
  },
  {
    id: 'helvetica_neue',
    label: 'Helvetica Neue',
    stack: "'Helvetica Neue', Helvetica, Arial, 'Segoe UI', sans-serif",
  },
  {
    id: 'avenir_next',
    label: 'Avenir Next',
    stack: "'Avenir Next', Avenir, 'Century Gothic', 'Segoe UI', sans-serif",
  },
  {
    id: 'futura',
    label: 'Futura',
    stack: "Futura, 'Century Gothic', 'Trebuchet MS', sans-serif",
  },
  {
    id: 'didot',
    label: 'Didot',
    stack: "Didot, 'Bodoni Moda', 'Bodoni MT', 'Playfair Display', Georgia, serif",
  },
] as const;

export const LYRICS_FONT_STACK: Record<LyricsFont, string> = LYRICS_FONTS.reduce(
  (acc, f) => {
    acc[f.id] = f.stack;
    return acc;
  },
  {} as Record<LyricsFont, string>
);

export const LYRICS_FONT_LABELS: Record<LyricsFont, string> = LYRICS_FONTS.reduce(
  (acc, f) => {
    acc[f.id] = f.label;
    return acc;
  },
  {} as Record<LyricsFont, string>
);

export type WordIconKey =
  | 'flame'
  | 'waves'
  | 'hourglass'
  | 'clock'
  | 'moon'
  | 'sun'
  | 'star'
  | 'heart'
  | 'car'
  | 'plane'
  | 'cloud_rain'
  | 'cloud'
  | 'zap'
  | 'music'
  | 'phone'
  | 'eye'
  | 'home'
  | 'building'
  | 'map_pin'
  | 'coins'
  | 'crown'
  | 'flower'
  | 'leaf'
  | 'snowflake'
  | 'key'
  | 'lock'
  | 'sparkles'
  | 'bell'
  | 'compass'
  | 'gem';

const WORD_ICON_RULES: ReadonlyArray<[RegExp, WordIconKey]> = [
  [/^(fire|flame|flames|burn|burning|burned|ashes|blaze|smoke|heat)$/, 'flame'],
  [/^(water|waters|wave|waves|ocean|sea|tide|tidal|river|swim|drown|shore)$/, 'waves'],
  [/^(wait|waiting|waited|patience|pause|slow|slows|slowly|forever)$/, 'hourglass'],
  [/^(minute|minutes|clock|clocks|time|hour|hours|second|seconds|midnight|late|early|today|tomorrow)$/, 'clock'],
  [/^(moon|lunar|night|nights|tonight|dark|darkness|eclipse)$/, 'moon'],
  [/^(sun|sunny|sunshine|sunlight|morning|dawn|day|daylight|light|lights|bright|shine|shining|glow)$/, 'sun'],
  [/^(star|stars|starlight|galaxy|space|universe|cosmos|heaven|sky|skies)$/, 'star'],
  [/^(heart|hearts|love|loved|loving|lover|crush|soul|kiss|feel|feeling)$/, 'heart'],
  [/^(car|cars|drive|driving|drove|road|roads|highway|street|streets|wheel|wheels|ride|riding|fast|speed)$/, 'car'],
  [/^(plane|planes|fly|flying|flew|flight|wing|wings|bird|birds|high|soar|paper)$/, 'plane'],
  [/^(rain|raining|storm|tears|tear|cry|crying|cryin|pour|pouring|wet|drop|drops)$/, 'cloud_rain'],
  [/^(cloud|clouds|dream|dreaming|dreams|fog|mist|air|wind|breeze)$/, 'cloud'],
  [/^(electric|lightning|thunder|spark|sparks|shock|flash|power|energy|pulse|neon)$/, 'zap'],
  [/^(music|song|songs|sing|singing|sound|sounds|beat|rhythm|dance|dancing|melody|voice|loud|hear|listen)$/, 'music'],
  [/^(call|calling|called|phone|ring|ringing|text|message|talk|talking|tell|told|say|said|speak|whisper)$/, 'phone'],
  [/^(eye|eyes|see|seeing|saw|look|looking|watch|watching|blind|blinding|vision|mirror|sight)$/, 'eye'],
  [/^(home|house|room|door|window|bed|floor|wall|walls|roof|inside)$/, 'home'],
  [/^(city|cities|town|downtown|tower|skyline|club|world|place)$/, 'building'],
  [/^(map|maps|way|path|lost|where|here|far|away|journey|walk|walking|run|running|miles)$/, 'map_pin'],
  [/^(money|cash|coin|coins|gold|golden|pay|paid|rich|dollar|dollars|price|cost|buy|lucky|bank)$/, 'coins'],
  [/^(king|queen|crown|royal|throne|empire|rule|gold)$/, 'crown'],
  [/^(flower|flowers|rose|roses|bloom|blooming|petal|garden)$/, 'flower'],
  [/^(tree|trees|leaf|leaves|forest|woods|branch|branches|root|roots|green|earth|grow)$/, 'leaf'],
  [/^(cold|ice|icy|snow|winter|freeze|frozen|chill)$/, 'snowflake'],
  [/^(key|keys|unlock|open|secret)$/, 'key'],
  [/^(lock|locked|safe|cage|trap|trapped|hold|holding|keep|keeping)$/, 'lock'],
  [/^(magic|magical|wonder|shimmer|glitter|sparkle|shine|miracle)$/, 'sparkles'],
  [/^(bell|bells|alarm|wake|waking|awake|alert|chime)$/, 'bell'],
  [/^(north|south|east|west|compass|direction|turn|turning|spin|spinning)$/, 'compass'],
  [/^(diamond|diamonds|crystal|jewel|pearl|shine|precious|treasure)$/, 'gem'],
];

/**
 * Matches a lyric word to a semantic vector icon key (for Visual, Fisheye Visual, and Codestyle Visual).
 */
export function matchWordIcon(rawWord: string): WordIconKey | null {
  const clean = rawWord.toLowerCase().replace(/[^a-z]/g, '');
  if (clean.length < 3) return null;
  for (const [re, icon] of WORD_ICON_RULES) {
    if (re.test(clean)) return icon;
  }
  return null;
}

export interface SmartLyricsInput {
  track: Track;
  palette: RimPalette;
  bpm: number | null;
  lyricsSample?: string;
  instrumental?: boolean;
}

export interface SmartLyricsDecision {
  style: LyricsStyle;
  font: LyricsFont;
  reason: string;
}

const SERIF_MOOD_RE =
  /\b(ballad|piano|acoustic|orchestra|love|soul|romance|moon|dream|nocturne|classic|velvet|slow|midnight)\b/i;
const GEOMETRIC_MOOD_RE =
  /\b(synth|retro|neon|cyber|city|lights|electric|blinding|future|disco|daft|punk|drive|night|turbo|rave|fa fa fa)\b/i;
const ROUNDED_MOOD_RE =
  /\b(happy|summer|sun|safe|sound|funk|groove|bounce|magic|pop|indie|smile|shine|rainbow|vibe)\b/i;
const BOLD_SWISS_RE =
  /\b(rap|hip|trap|bass|hard|fire|burn|wild|club|drill|rock|rage|power|operation|mole|mafia|gang)\b/i;

/**
 * Auto-picks one of Verci's 7 typefaces to complement the chosen lyrics style and music mood.
 */
export function chooseSmartLyricsFont(
  style: LyricsStyle,
  track: Track,
  palette: RimPalette,
  bpm: number | null
): LyricsFont {
  if (VERCI_STYLE_MAP[style].usesNativeColors) {
    return 'sf_pro';
  }

  const text = `${track.title} ${track.artist} ${track.album}`;
  const [, s1, v1] = rgbToHsv(palette.hot[0], palette.hot[1], palette.hot[2]);
  const [, s2, v2] = rgbToHsv(palette.deep[0], palette.deep[1], palette.deep[2]);
  const avgSat = (s1 + s2) * 0.5;
  const avgVal = (v1 + v2) * 0.5;

  if (style === 'cinema_sub') {
    return avgSat < 0.48 ? 'didot' : 'new_york';
  }
  if (style === 'karaoke_glass') {
    return 'sf_pro';
  }
  if (style === 'liquid_glow') {
    return 'avenir_next';
  }
  if (style === 'vinyl_sleeve') {
    return 'sf_rounded';
  }
  if (style === 'constellation') {
    return avgVal < 0.48 || SERIF_MOOD_RE.test(text) ? 'didot' : 'new_york';
  }
  if (style === 'branches') {
    return 'new_york';
  }
  if (style === 'web') {
    return BOLD_SWISS_RE.test(text) ? 'helvetica_neue' : 'futura';
  }
  if (style === 'codestyle' || style === 'codestyle_visual') {
    return 'sf_pro';
  }

  if (BOLD_SWISS_RE.test(text)) {
    return style === 'ship' ? 'futura' : 'helvetica_neue';
  }
  if (GEOMETRIC_MOOD_RE.test(text) || (bpm !== null && bpm >= 122)) {
    return style === 'fisheye' || style === 'fisheye_visual' ? 'futura' : 'avenir_next';
  }
  if (ROUNDED_MOOD_RE.test(text)) {
    return style === 'visual' || style === 'fisheye_visual' ? 'sf_rounded' : 'avenir_next';
  }
  if (SERIF_MOOD_RE.test(text) || (bpm !== null && bpm <= 88)) {
    return avgSat < 0.45 ? 'didot' : 'new_york';
  }

  const seed = hashString(`font:${track.id}:${style}`);
  const pool: LyricsFont[] =
    style === 'visual'
      ? ['sf_rounded', 'avenir_next', 'sf_pro']
      : style === 'ship'
        ? ['futura', 'avenir_next', 'helvetica_neue']
        : ['helvetica_neue', 'futura', 'sf_pro', 'didot'];
  return pool[seed % pool.length];
}

const CONSTELLATION_RE =
  /\b(star|stars|moon|midnight|sky|cosmos|galaxy|space|dream|dreaming|night|heaven|astral|orbit|aurora|nebula)\b/i;
const CODESTYLE_RE =
  /\b(code|cyber|digital|glitch|robot|machine|system|data|matrix|electric|techno|computer|daft|punk|algorithm|binary|static|neon|synth)\b/i;
const MONEY_RE =
  /\b(money|cash|dollar|rich|gold|golden|diamond|pay|paid|bank|million|billion|coin|luxury|gucci|prada|flex|bills)\b/i;
const MESSAGES_RE =
  /\b(call|text|message|phone|tell|told|say|said|talk|crush|miss|missed|sorry|hello|goodbye|love|baby|reply|letter|whisper)\b/i;
const NOTIFICATIONS_RE =
  /\b(wake|morning|alarm|alert|tonight|clock|wait|waiting|minute|hour|late|screen|remember|forget|remind)\b/i;
const WEB_RE =
  /\b(web|spider|tangle|trap|trapped|dark|shadow|shadows|toxic|venom|haunt|wicked|maze|twist|wicked|after hours|blinding)\b/i;
const BRANCHES_RE =
  /\b(tree|forest|woods|river|bloom|flower|rose|root|grow|earth|wind|rain|acoustic|piano|folk|indie|autumn|spring|nature|green)\b/i;
const KINETIC_HIGH_RE =
  /\b(dance|party|club|rave|jump|rush|wild|fire|burn|blast|hyper|turbo|bounce|groove|funk|disco|sound|safe)\b/i;

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hueDistance(h1: number, h2: number): number {
  const d = Math.abs(h1 - h2);
  return Math.min(d, 1 - d);
}

/**
 * Automatically picks the most fitting Verci lyrics style (across all 13 Mac & Windows styles)
 * using track metadata, lyric imagery/icon density, live BPM, and album palette mood.
 */
export function chooseSmartLyricsStyle(input: SmartLyricsInput): SmartLyricsDecision {
  const { track, palette, bpm, lyricsSample = '', instrumental = false } = input;
  const pick = (style: LyricsStyle, reason: string): SmartLyricsDecision => ({
    style,
    font: chooseSmartLyricsFont(style, track, palette, bpm),
    reason,
  });

  const metaText = `${track.title} ${track.artist} ${track.album}`;
  const fullText = `${metaText} ${lyricsSample.slice(0, 900)}`;

  const [h1, s1, v1] = rgbToHsv(palette.hot[0], palette.hot[1], palette.hot[2]);
  const [h2, s2, v2] = rgbToHsv(palette.deep[0], palette.deep[1], palette.deep[2]);
  const avgSat = (s1 + s2) * 0.5;
  const avgVal = (v1 + v2) * 0.5;
  const spread = hueDistance(h1, h2);

  // Compute icon match density on lyric sample
  let iconMatches = 0;
  let sampleWordCount = 0;
  if (lyricsSample) {
    const words = lyricsSample.slice(0, 600).split(/\s+/).filter(Boolean);
    sampleWordCount = words.length;
    for (const w of words) {
      if (matchWordIcon(w)) iconMatches++;
    }
  }
  const iconDensity = sampleWordCount > 12 ? iconMatches / sampleWordCount : 0;

  if (instrumental) {
    return pick('constellation', 'Instrumental ambient drift');
  }

  // 1. Strong thematic metadata cues first (so iconic tracks feel tailored)
  if (MONEY_RE.test(metaText)) {
    return pick('native_money', 'Wallet & luxury lyrical theme');
  }
  if (CODESTYLE_RE.test(metaText)) {
    return iconDensity >= 0.12
      ? pick('codestyle_visual', 'Electronic synth & rich imagery')
      : pick('codestyle', 'Electronic / digital aesthetic');
  }
  if (CONSTELLATION_RE.test(metaText)) {
    return pick('constellation', 'Nocturnal / celestial atmosphere');
  }
  if (WEB_RE.test(metaText)) {
    return pick('web', 'Dark atmospheric tension');
  }
  if (MESSAGES_RE.test(metaText)) {
    return pick('native_messages', 'Conversational & personal tone');
  }
  if (BRANCHES_RE.test(metaText)) {
    return pick('branches', 'Organic acoustic phrasing');
  }
  if (NOTIFICATIONS_RE.test(metaText)) {
    return pick('native_notifications', 'Time & lock-screen motif');
  }

  // 2. Live BPM when Beat Sync is active
  if (bpm !== null && bpm >= 55 && bpm <= 220) {
    if (bpm >= 132) {
      return iconDensity >= 0.14
        ? pick('fisheye_visual', `High-tempo imagery · ${bpm} BPM`)
        : pick('fisheye', `High-energy pulse · ${bpm} BPM`);
    }
    if (bpm >= 112) {
      return pick('ship', `Driving 3D kinetic groove · ${bpm} BPM`);
    }
    if (bpm >= 92) {
      return iconDensity >= 0.13
        ? pick('visual', `Mid-tempo visual groove · ${bpm} BPM`)
        : pick('native_messages', `Conversational mid-tempo · ${bpm} BPM`);
    }
    return avgVal < 0.45
      ? pick('constellation', `Slow nocturnal tempo · ${bpm} BPM`)
      : pick('branches', `Relaxed lyrical flow · ${bpm} BPM`);
  }

  // 3. Lyric imagery density -> Visual / Fisheye Visual
  if (iconDensity >= 0.16) {
    return KINETIC_HIGH_RE.test(fullText) || avgSat >= 0.58
      ? pick('fisheye_visual', 'Vivid imagery & kinetic energy')
      : pick('visual', 'Rich visual lyric imagery');
  }

  // 4. Secondary lyric-body cues
  if (KINETIC_HIGH_RE.test(metaText)) {
    return spread >= 0.22
      ? pick('ship', 'Upbeat 3D kinetic typography')
      : pick('fisheye', 'Punchy kinetic lens bounce');
  }
  if (CONSTELLATION_RE.test(fullText) && avgVal < 0.5) {
    return pick('constellation', 'Starlit mood & dark cover');
  }
  if (MESSAGES_RE.test(fullText) && avgSat < 0.55) {
    return pick('native_messages', 'Intimate dialogue lyrics');
  }

  // 5. Artwork palette + deterministic track tie-breaker across rich families
  const seed = hashString(`${track.id}:${track.title}`);
  if (avgVal < 0.34) {
    const darkPool: LyricsStyle[] = ['constellation', 'web', 'codestyle', 'native_notifications'];
    const picked = darkPool[seed % darkPool.length];
    return pick(picked, 'Moody low-key artwork palette');
  }
  if (avgSat >= 0.55 && spread >= 0.24) {
    const vividPool: LyricsStyle[] = [
      'liquid_glow',
      'karaoke_glass',
      'ship',
      'fisheye',
      'visual',
      'fisheye_visual',
    ];
    const picked = vividPool[seed % vividPool.length];
    return pick(picked, 'Vibrant contrasting album cover');
  }
  const balancedPool: LyricsStyle[] = [
    'karaoke_glass',
    'cinema_sub',
    'vinyl_sleeve',
    'ship',
    'visual',
    'branches',
    'native_messages',
    'native_notifications',
  ];
  const picked = balancedPool[seed % balancedPool.length];
  return pick(picked, 'Balanced artwork & track pacing');
}
