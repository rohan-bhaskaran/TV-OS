import type { RgbTuple, RimStyle } from '../types';

/**
 * Enhanced WebGL2 (GLSL ES 3.00) port of Lumn.Rim.hlsl recovered from
 * ARKProprietary.Lumn v1.1.2.0 (Lumn.exe).
 *
 * Preserves the exact core mathematical model:
 *  - SdRoundedBox + reversed Sstep inner lip
 *  - ColorAt cosine balance blend, LUMA601 saturation boost (1.35), 1.06 scale,
 *    secondary lift, and drop-bloom amplification
 *  - ThickAt 3-harmonic liquid wobble + Bloom expansion
 *  - Analytical Gaussian blur stack via Abramowitz-Stegun 7.1.26 Normal CDF (Phi)
 *
 * Upgraded with:
 *  - Incandescent liquid-glass inner plasma ridge & anti-banding dither
 *  - Enhanced styles (Ambient, Orbit, Dual Orbit, Pulse, Side Curtains, Wave)
 *  - 4 new aesthetic styles (Aurora, Prism, Corner Halos, Horizon Glow)
 */

const VERTEX_SHADER = `#version 300 es
precision highp float;

const vec2 POSITIONS[6] = vec2[6](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0, -1.0),
  vec2( 1.0,  1.0)
);

void main() {
  gl_Position = vec4(POSITIONS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2  uSizePts;   // viewport size in DIPs/CSS px
uniform float uScale;     // devicePixelRatio (pixels per point)
uniform float uTime;      // liquid-flow time, seconds (0 when animation is off)
uniform float uPhase;     // rotation offset in turns
uniform float uCorner;    // screen corner radius, points
uniform float uBalance;   // primary color share of the loop (0.15..0.85)
uniform float uBloom;     // drop-bloom envelope 0..1
uniform vec3  uHot;       // primary RGB 0..1
uniform vec3  uDeep;      // secondary RGB 0..1
uniform float uThickMul;  // thickness multiplier (0.15..2.5)
uniform float uGlow;      // glow intensity (0..3.0)
uniform float uCoreOnly;  // 1.0 = crisp band only
uniform int   uRimStyle;  // 0..9

out vec4 fragColor;

const float PI = 3.14159265;
const float TWO_PI = 6.28318530718;
const vec3  LUMA601 = vec3(0.299, 0.587, 0.114);
const vec3  REC709  = vec3(0.2126, 0.7152, 0.0722);
const float SIGMA_PER_RADIUS = 0.945;
const float GROUP_SATURATION = 1.18;
const float SPANDREL_SIDE    = 0.46329; // sqrt(1 - pi/4)

float saturate(float x) { return clamp(x, 0.0, 1.0); }
vec3  saturate3(vec3 x) { return clamp(x, 0.0, 1.0); }

float SdRoundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Explicit smoothstep supporting reversed edges (e0 > e1)
float Sstep(float e0, float e1, float x) {
  float t = saturate((x - e0) / (e1 - e0));
  return t * t * (3.0 - 2.0 * t);
}

float ThetaAt(vec2 c) {
  return atan(c.y, c.x) / TWO_PI + 0.5 + uPhase;
}

vec3 ColorAt(float theta) {
  float tw = fract(theta);
  float p = clamp(uBalance, 0.15, 0.85);
  float w = tw < p
    ? 0.5 - 0.5 * cos(tw / p * PI)
    : 0.5 + 0.5 * cos((tw - p) / (1.0 - p) * PI);
  float raw = w;
  w = Sstep(0.3, 0.7, w);
  vec3 col = uHot + (uDeep - uHot) * w;
  float g = dot(col, LUMA601);
  col = g + (col - g) * 1.35;
  col = saturate3(col * 1.06);
  float lift = 0.6 * Sstep(0.12, 1.0, raw);
  col = saturate3(col * (1.0 + lift));
  float b = saturate(uBloom);
  if (b > 0.0) {
    float gb = dot(col, LUMA601);
    col = gb + (col - gb) * (1.0 + 0.7 * b);
    col = saturate3(col * (1.0 + 0.85 * b));
  }
  return col;
}

// Smooth cosine spectrum for Prism / Aurora iridescence
vec3 IridescentTint(float t) {
  return 0.58 + 0.42 * cos(TWO_PI * (t + vec3(0.0, 0.33, 0.67)));
}

float ThickAt(float theta) {
  float wob = sin(theta * 3.0 * TWO_PI - uTime * 1.1) * 0.55
            + sin(theta * 6.0 * TWO_PI + uTime * 0.75) * 0.25
            + sin(theta * 9.0 * TWO_PI + uTime * 1.6) * 0.12;
  float thick = (7.0 + 1.8 * wob) * uThickMul + uBloom * 9.0;
  return max(thick, 2.0);
}

// Normal CDF via Abramowitz-Stegun 7.1.26 erf (|err| < 1.5e-7)
float Phi(float x) {
  float z = abs(x) * 0.70710678;
  float t = 1.0 / (1.0 + 0.3275911 * z);
  float y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-z * z);
  float signedErf = x >= 0.0 ? y : -y;
  return 0.5 * (1.0 + signedErf);
}

float Interval(float x, float a, float b, float s) {
  return Phi((b - x) / s) - Phi((a - x) / s);
}

float BandCoverage(vec2 pos, float reach, float s) {
  float outerCov = Interval(pos.x, 0.0, uSizePts.x, s) * Interval(pos.y, 0.0, uSizePts.y, s);
  float t = min(reach, 0.5 * min(uSizePts.x, uSizePts.y));
  float innerCov = Interval(pos.x, t, uSizePts.x - t, s) * Interval(pos.y, t, uSizePts.y - t, s);
  float side = max(uCorner - t, 0.0) * SPANDREL_SIDE;
  if (side > 0.0) {
    float x0 = pos.x < 0.5 * uSizePts.x ? t : uSizePts.x - t - side;
    float y0 = pos.y < 0.5 * uSizePts.y ? t : uSizePts.y - t - side;
    innerCov -= Interval(pos.x, x0, x0 + side, s) * Interval(pos.y, y0, y0 + side, s);
  }
  return max(outerCov - innerCov, 0.0);
}

float BlurredReach(float theta, float s, float perimeter) {
  float k = -2.0 * PI * PI * s * s / (perimeter * perimeter);
  float wob = sin(theta * 3.0 * TWO_PI - uTime * 1.1) * 0.55 * exp(k * 9.0)
            + sin(theta * 6.0 * TWO_PI + uTime * 0.75) * 0.25 * exp(k * 36.0)
            + sin(theta * 9.0 * TWO_PI + uTime * 1.6) * 0.12 * exp(k * 81.0);
  float thick = max((7.0 + 1.8 * wob) * uThickMul + uBloom * 9.0, 2.0);
  return thick - 1.25;
}

// Per-angle intensity envelope for each border rim style (0..9)
float StyleEnvelope(float theta, vec2 c, vec2 normPos, out float tipHot, out float ribbonMix) {
  tipHot = 0.0;
  ribbonMix = -1.0;

  // 0 = Ambient (enhanced silky perimeter glow with delicate traveling sheen)
  if (uRimStyle == 0) {
    float sheen = 0.5 + 0.5 * sin(theta * 2.0 * TWO_PI - uTime * 0.85);
    tipHot = 0.14 * sheen;
    return 0.9 + 0.14 * sheen;
  }

  // 1 = Orbit (incandescent comet head + velvety plasma tail + subtle ghost echo)
  if (uRimStyle == 1) {
    float head = fract(uPhase * 2.3 + uTime * 0.135);
    float behind = fract(head - theta);
    float ahead = fract(theta - head);
    float tail = exp(-behind * 3.9) * smoothstep(0.0, 0.028, behind);
    float nose = smoothstep(0.055, 0.0, ahead);
    float comet = max(tail, nose);
    float echo = exp(-fract(head + 0.5 - theta) * 7.5) * 0.28;
    tipHot = smoothstep(0.075, 0.0, min(behind, ahead)) * 0.82;
    return clamp(0.11 + 1.02 * max(comet, echo), 0.0, 1.22);
  }

  // 2 = Dual Orbit (two contrasting luminous ribbons chasing symmetrically)
  if (uRimStyle == 2) {
    float headA = fract(uPhase * 2.0 + uTime * 0.115);
    float headB = fract(headA + 0.5);
    float behindA = fract(headA - theta);
    float aheadA = fract(theta - headA);
    float behindB = fract(headB - theta);
    float aheadB = fract(theta - headB);
    float arcA = max(exp(-behindA * 5.6) * smoothstep(0.0, 0.03, behindA), smoothstep(0.05, 0.0, aheadA));
    float arcB = max(exp(-behindB * 5.6) * smoothstep(0.0, 0.03, behindB), smoothstep(0.05, 0.0, aheadB));
    ribbonMix = arcB / max(arcA + arcB, 0.001);
    float tipA = smoothstep(0.06, 0.0, min(behindA, aheadA));
    float tipB = smoothstep(0.06, 0.0, min(behindB, aheadB));
    tipHot = max(tipA, tipB) * 0.72;
    return clamp(0.08 + 1.04 * max(arcA, arcB), 0.0, 1.22);
  }

  // 3 = Pulse (double-harmonic heartbeat swell + spatial perimeter wave)
  if (uRimStyle == 3) {
    float beat1 = pow(0.5 + 0.5 * sin(uTime * 2.35), 2.2);
    float beat2 = pow(0.5 + 0.5 * sin(uTime * 4.7 - 0.8), 3.0) * 0.35;
    float spatial = 0.88 + 0.12 * cos(theta * 2.0 * TWO_PI + uTime * 0.9);
    float breathe = (0.42 + 0.62 * beat1 + beat2 + uBloom * 0.55) * spatial;
    tipHot = clamp(beat1 * 0.45 + uBloom * 0.5, 0.0, 0.75);
    return clamp(breathe, 0.24, 1.28);
  }

  // 4 = Side Curtains (living vertical aurora curtains on left & right edges)
  if (uRimStyle == 4) {
    vec2 n = normalize(c + vec2(0.0001));
    float sideWeight = pow(abs(n.x), 1.55);
    float drift = 0.78 + 0.22 * sin(normPos.y * 5.2 - uTime * 1.45 + sign(n.x) * 1.2);
    tipHot = sideWeight * max(0.0, drift - 0.85) * 2.2;
    return clamp((0.09 + 1.02 * sideWeight) * drift, 0.08, 1.18);
  }

  // 5 = Wave (silky multi-crest liquid shimmer traveling continuously)
  if (uRimStyle == 5) {
    float waveA = 0.5 + 0.5 * sin(theta * 4.0 * TWO_PI - uTime * 2.6);
    float waveB = 0.5 + 0.5 * sin(theta * 7.0 * TWO_PI + uTime * 1.75);
    float crest = pow(waveA * 0.65 + waveB * 0.35, 1.35);
    tipHot = smoothstep(0.65, 1.0, crest) * 0.55;
    return clamp(0.24 + 0.88 * crest, 0.18, 1.2);
  }

  // 6 = Aurora (dreamy northern-lights curtains cascading along top & upper sides)
  if (uRimStyle == 6) {
    float topMask = smoothstep(0.92, 0.08, normPos.y);
    float ribbon1 = 0.5 + 0.5 * sin(normPos.x * 7.5 + uTime * 0.85 + sin(normPos.y * 4.0 - uTime * 0.5));
    float ribbon2 = 0.5 + 0.5 * sin(normPos.x * 13.0 - uTime * 1.25);
    float curtain = mix(ribbon1, ribbon2, 0.35);
    float intensity = (0.14 + 0.98 * topMask) * (0.64 + 0.46 * curtain);
    tipHot = topMask * smoothstep(0.62, 1.0, curtain) * 0.52;
    return clamp(intensity, 0.1, 1.25);
  }

  // 7 = Prism (liquid-glass iridescent refraction ring gliding smoothly around perimeter)
  if (uRimStyle == 7) {
    float glide = 0.5 + 0.5 * sin(theta * 3.0 * TWO_PI - uTime * 1.5);
    float facet = 0.5 + 0.5 * cos(theta * 6.0 * TWO_PI + uTime * 1.1);
    tipHot = 0.25 + 0.35 * glide * facet;
    return clamp(0.76 + 0.34 * glide + 0.12 * facet, 0.6, 1.22);
  }

  // 8 = Corner Halos (four sculptural corner beacons trading diagonal energy)
  if (uRimStyle == 8) {
    vec2 n = normalize(c + vec2(0.0001));
    float diag = abs(n.x * n.y) * 2.0; // peaks at 45-degree corners
    float cornerMask = pow(clamp(diag, 0.0, 1.0), 1.45);
    float pairSign = n.x * n.y >= 0.0 ? 1.0 : -1.0;
    float sway = 0.74 + 0.26 * sin(uTime * 1.65 * pairSign);
    tipHot = cornerMask * sway * 0.55;
    return clamp(0.08 + 1.12 * cornerMask * sway, 0.06, 1.25);
  }

  // 9 = Horizon Glow (warm cinematic OLED under-glow rising from bottom & lower sides)
  float bottomMask = smoothstep(0.06, 0.95, normPos.y);
  float swell = 0.82 + 0.18 * sin(normPos.x * 4.2 - uTime * 1.15) + uBloom * 0.35;
  tipHot = bottomMask * (0.28 + uBloom * 0.45);
  return clamp((0.08 + 1.08 * pow(bottomMask, 1.15)) * swell, 0.06, 1.28);
}

void main() {
  // Convert WebGL bottom-left origin to top-left DIP coordinates matching HLSL SV_Position / Scale
  vec2 pos = vec2(gl_FragCoord.x / uScale, uSizePts.y - gl_FragCoord.y / uScale);
  vec2 c = pos - uSizePts * 0.5;
  vec2 normPos = clamp(pos / max(uSizePts, vec2(1.0)), 0.0, 1.0);
  float d = -SdRoundedBox(c, uSizePts * 0.5, uCorner);

  // Early-out for interior pixels beyond maximum glow reach
  float maxReach = (14.0 * uThickMul + uBloom * 9.0) + 190.0 * max(uGlow, 0.4);
  if (d > maxReach) {
    fragColor = vec4(0.0);
    return;
  }

  float theta = ThetaAt(c);
  float tipHot = 0.0;
  float ribbonMix = -1.0;
  float env = StyleEnvelope(theta, c, normPos, tipHot, ribbonMix);
  vec3 col = ColorAt(theta);

  // Style-specific aesthetic color choreography
  if (uRimStyle == 2 && ribbonMix >= 0.0) {
    vec3 colA = saturate3(uHot * 1.28 + 0.06);
    vec3 colB = saturate3(uDeep * 1.32 + 0.06);
    col = mix(col, mix(colA, colB, ribbonMix), 0.7);
  } else if (uRimStyle == 6) {
    vec3 auroraShift = IridescentTint(normPos.x * 0.55 - uTime * 0.045);
    col = mix(col, saturate3(col * 0.72 + auroraShift * 0.48), 0.42);
  } else if (uRimStyle == 7) {
    vec3 prism = IridescentTint(theta * 1.5 - uTime * 0.075);
    col = mix(col, saturate3(mix(col, prism, 0.58) * 1.14), 0.68);
  }

  float styleThickBoost = 1.0;
  if (uRimStyle == 3) {
    styleThickBoost = 0.76 + 0.52 * env;
  } else if (uRimStyle == 5) {
    styleThickBoost = 0.84 + 0.34 * env;
  } else if (uRimStyle == 6 || uRimStyle == 9) {
    styleThickBoost = 0.82 + 0.44 * env;
  }

  float thick = ThickAt(theta) * styleThickBoost;
  float coreA = Sstep(thick, thick - 2.5, d) * saturate(env);

  // Liquid-glass incandescent highlight along the very edge of the rim (reacts to music bloom across all styles)
  float innerLip = Sstep(thick * 0.68, 0.0, d) * saturate(env);
  float bloomTip = clamp(tipHot + uBloom * 0.36, 0.0, 1.0);
  vec3 luminousCol = mix(col, vec3(1.0), clamp(innerLip * (0.22 + bloomTip * 0.44), 0.0, 0.72));

  if (uCoreOnly > 0.5) {
    fragColor = vec4(luminousCol * coreA, coreA);
    return;
  }

  float g = clamp(uGlow * (0.34 + 0.68 * env) * (1.0 + uBloom * 0.42), 0.0, 3.0);
  float b = min(g, 1.0);
  float e = max(0.0, g - 1.0) / 2.0;
  float perimeter = 2.0 * (uSizePts.x + uSizePts.y);

  float keep = 1.0 - coreA;
  {
    float s = 6.0 * SIGMA_PER_RADIUS;
    keep *= 1.0 - saturate(env) * BandCoverage(pos, BlurredReach(theta, s, perimeter) * styleThickBoost, s);
  }
  if (b > 0.01) {
    float s = 15.0 * b * SIGMA_PER_RADIUS;
    keep *= 1.0 - min(1.0, 0.9 * b) * saturate(env) * BandCoverage(pos, BlurredReach(theta, s, perimeter) * styleThickBoost, s);
  }
  if (e > 0.01) {
    float s = 15.0 * (1.0 + 2.0 * e) * SIGMA_PER_RADIUS;
    keep *= 1.0 - e * saturate(env) * BandCoverage(pos, BlurredReach(theta, s, perimeter) * styleThickBoost, s);
  }
  float alpha = 1.0 - keep;

  vec3 finalCol = mix(col, luminousCol, smoothstep(0.0, 0.85, coreA + innerLip * 0.5));
  float l = dot(finalCol, REC709);
  vec3 sat = saturate3(l + (finalCol - l) * GROUP_SATURATION);

  // Subtle sub-pixel dither prevents 8-bit banding across wide OLED glow halos
  float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  sat = saturate3(sat + dither);
  fragColor = vec4(sat * alpha, alpha);
}
`;

const RIM_STYLE_INDEX: Record<RimStyle, number> = {
  ambient: 0,
  orbit: 1,
  dual_orbit: 2,
  pulse: 3,
  sides: 4,
  wave: 5,
  aurora: 6,
  prism: 7,
  corners: 8,
  horizon: 9,
};

export interface RimRenderParams {
  widthPts: number;
  heightPts: number;
  scale: number;
  time: number;
  phase: number;
  corner: number;
  balance: number;
  bloom: number;
  hot: RgbTuple;
  deep: RgbTuple;
  thickMul: number;
  glow: number;
  rimStyle?: RimStyle;
  coreOnly?: boolean;
}

export class RimRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private uniforms: Record<string, WebGLUniformLocation | null>;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'default',
    });
    if (!gl) {
      throw new Error('WebGL2 is not available on this browser.');
    }
    this.gl = gl;
    this.program = this.createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);

    const names = [
      'uSizePts',
      'uScale',
      'uTime',
      'uPhase',
      'uCorner',
      'uBalance',
      'uBloom',
      'uHot',
      'uDeep',
      'uThickMul',
      'uGlow',
      'uCoreOnly',
      'uRimStyle',
    ];
    this.uniforms = Object.fromEntries(
      names.map((n) => [n, gl.getUniformLocation(this.program, n)])
    );
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create WebGL shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Rim shader compile failed: ${log}`);
    }
    return shader;
  }

  private createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    if (!prog) throw new Error('Failed to create WebGL program');
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Rim shader link failed: ${log}`);
    }
    return prog;
  }

  render(p: RimRenderParams): void {
    const { gl } = this;
    const pixelW = Math.max(1, Math.round(p.widthPts * p.scale));
    const pixelH = Math.max(1, Math.round(p.heightPts * p.scale));
    if (gl.canvas.width !== pixelW || gl.canvas.height !== pixelH) {
      gl.canvas.width = pixelW;
      gl.canvas.height = pixelH;
    }

    gl.viewport(0, 0, pixelW, pixelH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);

    gl.uniform2f(this.uniforms.uSizePts, p.widthPts, p.heightPts);
    gl.uniform1f(this.uniforms.uScale, p.scale);
    gl.uniform1f(this.uniforms.uTime, p.time);
    gl.uniform1f(this.uniforms.uPhase, p.phase);
    gl.uniform1f(this.uniforms.uCorner, p.corner);
    gl.uniform1f(this.uniforms.uBalance, p.balance);
    gl.uniform1f(this.uniforms.uBloom, p.bloom);
    gl.uniform3f(this.uniforms.uHot, p.hot[0], p.hot[1], p.hot[2]);
    gl.uniform3f(this.uniforms.uDeep, p.deep[0], p.deep[1], p.deep[2]);
    gl.uniform1f(this.uniforms.uThickMul, p.thickMul);
    gl.uniform1f(this.uniforms.uGlow, p.glow);
    gl.uniform1f(this.uniforms.uCoreOnly, p.coreOnly ? 1.0 : 0.0);
    gl.uniform1i(this.uniforms.uRimStyle, RIM_STYLE_INDEX[p.rimStyle ?? 'ambient']);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    this.gl.deleteProgram(this.program);
  }
}

/** CPU reference helpers mirroring Rim.hlsl for deterministic unit tests */
export function phiCdf(x: number): number {
  const z = Math.abs(x) * 0.70710678;
  const t = 1.0 / (1.0 + 0.3275911 * z);
  const y =
    1.0 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t *
      Math.exp(-z * z));
  const signedErf = x >= 0 ? y : -y;
  return 0.5 * (1.0 + signedErf);
}

export function thickAtReference(theta: number, time: number, thickMul: number, bloom: number): number {
  const twoPi = 2 * Math.PI;
  const wob =
    Math.sin(theta * 3 * twoPi - time * 1.1) * 0.55 +
    Math.sin(theta * 6 * twoPi + time * 0.75) * 0.25 +
    Math.sin(theta * 9 * twoPi + time * 1.6) * 0.12;
  return Math.max((7.0 + 1.8 * wob) * thickMul + bloom * 9.0, 2.0);
}

function sstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function colorAtReference(
  theta: number,
  balance: number,
  hot: RgbTuple,
  deep: RgbTuple,
  bloom: number
): RgbTuple {
  const tw = theta - Math.floor(theta);
  const p = Math.max(0.15, Math.min(0.85, balance));
  let w =
    tw < p
      ? 0.5 - 0.5 * Math.cos((tw / p) * Math.PI)
      : 0.5 + 0.5 * Math.cos(((tw - p) / (1 - p)) * Math.PI);
  const raw = w;
  w = sstep(0.3, 0.7, w);
  let col: RgbTuple = [
    hot[0] + (deep[0] - hot[0]) * w,
    hot[1] + (deep[1] - hot[1]) * w,
    hot[2] + (deep[2] - hot[2]) * w,
  ];
  const g = col[0] * 0.299 + col[1] * 0.587 + col[2] * 0.114;
  col = [
    Math.max(0, Math.min(1, (g + (col[0] - g) * 1.35) * 1.06)),
    Math.max(0, Math.min(1, (g + (col[1] - g) * 1.35) * 1.06)),
    Math.max(0, Math.min(1, (g + (col[2] - g) * 1.35) * 1.06)),
  ];
  const lift = 0.6 * sstep(0.12, 1.0, raw);
  col = [
    Math.max(0, Math.min(1, col[0] * (1 + lift))),
    Math.max(0, Math.min(1, col[1] * (1 + lift))),
    Math.max(0, Math.min(1, col[2] * (1 + lift))),
  ];
  const b = Math.max(0, Math.min(1, bloom));
  if (b > 0) {
    const gb = col[0] * 0.299 + col[1] * 0.587 + col[2] * 0.114;
    col = [
      Math.max(0, Math.min(1, (gb + (col[0] - gb) * (1 + 0.7 * b)) * (1 + 0.85 * b))),
      Math.max(0, Math.min(1, (gb + (col[1] - gb) * (1 + 0.7 * b)) * (1 + 0.85 * b))),
      Math.max(0, Math.min(1, (gb + (col[2] - gb) * (1 + 0.7 * b)) * (1 + 0.85 * b))),
    ];
  }
  return col;
}
