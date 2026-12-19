import type { RgbTuple, RimStyle } from '../types';

/**
 * Verbatim WebGL2 (GLSL ES 3.00) port of Lumn.Rim.hlsl recovered from
 * ARKProprietary.Lumn v1.1.2.0 (Lumn.exe).
 *
 * Preserves the exact mathematical model:
 *  - SdRoundedBox + reversed Sstep inner lip
 *  - ColorAt cosine balance blend, LUMA601 saturation boost (1.35), 1.06 scale,
 *    secondary lift, and drop-bloom amplification
 *  - ThickAt 3-harmonic liquid wobble + Bloom expansion
 *  - Analytical Gaussian blur stack via Abramowitz-Stegun 7.1.26 Normal CDF (Phi)
 *  - REC709 group saturation (1.15) and premultiplied RGBA output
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
uniform int   uRimStyle;  // 0=ambient, 1=orbit, 2=dual_orbit, 3=pulse, 4=sides, 5=wave

out vec4 fragColor;

const float PI = 3.14159265;
const vec3  LUMA601 = vec3(0.299, 0.587, 0.114);
const vec3  REC709  = vec3(0.2126, 0.7152, 0.0722);
const float SIGMA_PER_RADIUS = 0.945;
const float GROUP_SATURATION = 1.15;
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
  return atan(c.y, c.x) / (2.0 * PI) + 0.5 + uPhase;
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

float ThickAt(float theta) {
  float wob = sin(theta * 3.0 * 2.0 * PI - uTime * 1.1) * 0.55
            + sin(theta * 6.0 * 2.0 * PI + uTime * 0.75) * 0.25
            + sin(theta * 9.0 * 2.0 * PI + uTime * 1.6) * 0.12;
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
  float wob = sin(theta * 3.0 * 2.0 * PI - uTime * 1.1) * 0.55 * exp(k * 9.0)
            + sin(theta * 6.0 * 2.0 * PI + uTime * 0.75) * 0.25 * exp(k * 36.0)
            + sin(theta * 9.0 * 2.0 * PI + uTime * 1.6) * 0.12 * exp(k * 81.0);
  float thick = max((7.0 + 1.8 * wob) * uThickMul + uBloom * 9.0, 2.0);
  return thick - 1.25;
}

// Per-angle intensity envelope for each border rim style (0..5)
float StyleEnvelope(float theta, vec2 c) {
  // 0 = Ambient (classic full-perimeter Lumn glow)
  if (uRimStyle == 0) return 1.0;

  // 1 = Orbit (single luminous comet racing smoothly around all 4 edges with soft feathered nose + tail)
  if (uRimStyle == 1) {
    float head = fract(uPhase * 2.4 + uTime * 0.14);
    float behind = fract(head - theta);
    float ahead = fract(theta - head);
    float tail = exp(-behind * 4.4) * smoothstep(0.0, 0.035, behind);
    float nose = smoothstep(0.06, 0.0, ahead);
    return clamp(0.14 + 0.96 * max(tail, nose), 0.0, 1.15);
  }

  // 2 = Dual Orbit (two opposing ribbons chasing symmetrically around the border with soft feathered noses)
  if (uRimStyle == 2) {
    float headA = fract(uPhase * 2.1 + uTime * 0.12);
    float headB = fract(headA + 0.5);
    float behindA = fract(headA - theta);
    float aheadA = fract(theta - headA);
    float behindB = fract(headB - theta);
    float aheadB = fract(theta - headB);
    float arcA = max(exp(-behindA * 6.5) * smoothstep(0.0, 0.035, behindA), smoothstep(0.055, 0.0, aheadA));
    float arcB = max(exp(-behindB * 6.5) * smoothstep(0.0, 0.035, behindB), smoothstep(0.055, 0.0, aheadB));
    return clamp(0.10 + 0.98 * max(arcA, arcB), 0.0, 1.15);
  }

  // 3 = Pulse (rhythmic breathing halo around the entire screen perimeter)
  if (uRimStyle == 3) {
    float breathe = 0.55 + 0.45 * sin(uTime * 2.6) + uBloom * 0.45;
    return clamp(breathe, 0.25, 1.25);
  }

  // 4 = Side Curtains (focused left/right edge ambilight fading softly into top/bottom)
  if (uRimStyle == 4) {
    vec2 n = normalize(c + vec2(0.0001));
    float sideWeight = pow(abs(n.x), 1.6);
    return 0.12 + 0.95 * sideWeight;
  }

  // 5 = Wave (multi-crest flowing harmonic shimmer rippling around all edges)
  float waveA = 0.5 + 0.5 * sin(theta * 4.0 * 2.0 * PI - uTime * 2.8);
  float waveB = 0.5 + 0.5 * sin(theta * 7.0 * 2.0 * PI + uTime * 1.9);
  return clamp(0.28 + 0.78 * (waveA * 0.65 + waveB * 0.35), 0.15, 1.15);
}

void main() {
  // Convert WebGL bottom-left origin to top-left DIP coordinates matching HLSL SV_Position / Scale
  vec2 pos = vec2(gl_FragCoord.x / uScale, uSizePts.y - gl_FragCoord.y / uScale);
  vec2 c = pos - uSizePts * 0.5;
  float d = -SdRoundedBox(c, uSizePts * 0.5, uCorner);

  // Early-out for interior pixels beyond maximum glow reach (matches Lumn's 4-strip optimization)
  float maxReach = (12.0 * uThickMul + uBloom * 9.0) + 180.0 * max(uGlow, 0.4);
  if (d > maxReach) {
    fragColor = vec4(0.0);
    return;
  }

  float theta = ThetaAt(c);
  float env = StyleEnvelope(theta, c);
  vec3 col = ColorAt(theta);
  float styleThickBoost = uRimStyle == 3 ? (0.78 + 0.48 * env) : 1.0;
  float thick = ThickAt(theta) * styleThickBoost;
  float coreA = Sstep(thick, thick - 2.5, d) * saturate(env);
  if (uCoreOnly > 0.5) {
    fragColor = vec4(col * coreA, coreA);
    return;
  }

  float g = clamp(uGlow * (0.35 + 0.65 * env), 0.0, 3.0);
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

  float l = dot(col, REC709);
  vec3 sat = saturate3(l + (col - l) * GROUP_SATURATION);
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
      powerPreference: 'low-power',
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
