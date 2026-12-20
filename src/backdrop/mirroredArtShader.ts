import type { BackdropStyle } from '../types';

/**
 * Upgraded WebGL2 (GLSL ES 3.00) MirroredArtView shader for TV-OS.
 *
 * Quality & fluidity upgrades:
 *  - Full HiDPI rendering up to 2.0x DPR with WebGL2 mipmaps on high-res static art
 *  - Subtle Contrast Adaptive Sharpening (CAS) on the centered full-screen artwork
 *  - Analytical float-precision curl & liquid wave refraction (zero 8-bit stair-stepping)
 *  - Real-time 13-tap dual-ring GPU blur on mirrored side wings (zero CPU stall)
 *  - 4 aesthetic backdrop motion modes: Liquid Wave, Aurora Silk, Beat Pulse, Studio Crisp
 *  - Hardware crossfade between previous and incoming artwork + anti-banding OLED dither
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

uniform sampler2D uImg;      // current artwork or live motion video frame
uniform sampler2D uImgPrev;  // previous artwork for smooth GPU crossfade

uniform vec2  uSize;         // viewport size in CSS points
uniform float uScale;        // render pixel scale (up to 2.0x)
uniform float uSide;         // center tile side in CSS points
uniform vec4  uCrop;         // current centered square crop: x, y, w, h
uniform vec4  uCropPrev;     // previous centered square crop: x, y, w, h
uniform float uMix;          // crossfade 0..1 (0 = prev, 1 = current)
uniform vec2  uAmount;       // warp A, warp B in view units
uniform vec3  uMask;         // solid, clear (fractions of width from each edge), on
uniform vec2  uMapOffsetA;   // animated drift offset A
uniform vec2  uMapOffsetB;   // animated drift offset B
uniform float uDim;          // ambient dimming for foreground legibility (0..1)
uniform float uBlurRadius;   // wing blur radius in tile UV space
uniform float uZoom;         // subtle organic breathing zoom
uniform float uTime;         // damped animation clock (seconds)
uniform float uBloom;        // damped beat bloom (0..1)
uniform int   uBackdropMode; // 0=liquid_wave, 1=aurora_silk, 2=vinyl_pulse, 3=pure_crisp
uniform float uSharpen;      // center tile CAS strength (0..0.5)

out vec4 fragColor;

const float TWO_PI = 6.28318530718;

// Analytical divergence-free harmonic curl field (zero 8-bit quantization)
vec2 flowField(vec2 uv, float seedA, float seedB) {
  float nx = uv.x;
  float ny = uv.y;
  float dx =
    0.24 * sin(TWO_PI * (nx + seedA)) * cos(TWO_PI * (ny + seedB)) +
    0.15 * cos(TWO_PI * (2.0 * ny - nx + seedB)) +
    0.09 * sin(TWO_PI * (2.0 * nx + ny + seedA * 1.7));
  float dy =
    -0.24 * cos(TWO_PI * (nx + seedA)) * sin(TWO_PI * (ny + seedB)) +
    0.15 * sin(TWO_PI * (2.0 * nx - ny + seedA)) +
    0.09 * cos(TWO_PI * (nx + 2.0 * ny + seedB * 1.3));
  return vec2(dx, dy);
}

// Multi-harmonic ocean-surface liquid wave displacement + caustic specular value
vec3 liquidWaveField(vec2 uv, float t, float bloom) {
  float w1 = sin(uv.x * 7.2 + uv.y * 3.1 - t * 1.35);
  float w2 = cos(uv.x * 4.4 - uv.y * 6.8 + t * 1.05);
  float w3 = sin((uv.x + uv.y) * 10.5 - t * 1.85 + w1 * 0.7);
  float w4 = cos((uv.x * 1.3 - uv.y * 0.9) * 13.0 + t * 1.55);

  float dx = (w1 * 0.52 + w3 * 0.30 + w4 * 0.18) * (1.0 + bloom * 0.45);
  float dy = (w2 * 0.52 - w3 * 0.28 + w4 * 0.20) * (1.0 + bloom * 0.45);

  // Specular caustic ridge where wave crests converge
  float caustic = pow(clamp(0.5 + 0.5 * sin(w1 * 2.1 + w2 * 2.1 + w3 * 1.4), 0.0, 1.0), 6.0);
  return vec3(dx, dy, caustic);
}

vec2 mirrorTileUv(vec2 tilePos) {
  float tile = floor(tilePos.x);
  float f = tilePos.x - tile;
  if (mod(tile, 2.0) != 0.0) {
    f = 1.0 - f;
  }
  return vec2(clamp(f, 0.001, 0.999), clamp(tilePos.y, 0.001, 0.999));
}

vec3 sampleBlendedArt(vec2 tilePos) {
  vec2 m = mirrorTileUv(tilePos);
  vec3 cur = texture(uImg, uCrop.xy + m * uCrop.zw).rgb;
  if (uMix >= 0.999) return cur;
  vec3 prev = texture(uImgPrev, uCropPrev.xy + m * uCropPrev.zw).rgb;
  return mix(prev, cur, uMix);
}

// Contrast Adaptive Sharpening (CAS) for museum-crisp centered full-screen artwork
vec3 sampleCrispCenter(vec2 tilePos, float strength) {
  vec3 c = sampleBlendedArt(tilePos);
  if (strength <= 0.001) return c;
  float px = 1.0 / max(uSide * uScale, 320.0);
  vec3 n = sampleBlendedArt(tilePos + vec2(0.0, -px));
  vec3 s = sampleBlendedArt(tilePos + vec2(0.0,  px));
  vec3 e = sampleBlendedArt(tilePos + vec2( px, 0.0));
  vec3 w = sampleBlendedArt(tilePos + vec2(-px, 0.0));

  vec3 mn = min(c, min(min(n, s), min(e, w)));
  vec3 mx = max(c, max(max(n, s), max(e, w)));
  vec3 avg = (n + s + e + w) * 0.25;
  // Adaptive weight avoids haloing on already-high-contrast edges
  float contrast = clamp(length(mx - mn), 0.0, 1.0);
  float k = strength * (1.0 - 0.55 * contrast);
  return clamp(c + (c - avg) * (k * 2.2), 0.0, 1.0);
}

// Smooth 13-tap dual-ring GPU blur across mirrored tiles (zero CPU stall)
vec3 sampleBlurredWings(vec2 tilePos, float r) {
  vec3 sum = sampleBlendedArt(tilePos) * 0.22;
  float w1 = 0.085;
  float w2 = 0.045;
  float r1 = r * 0.55;
  float r2 = r;

  sum += sampleBlendedArt(tilePos + vec2( r1,          0.0       )) * w1;
  sum += sampleBlendedArt(tilePos + vec2(-r1,          0.0       )) * w1;
  sum += sampleBlendedArt(tilePos + vec2( r1 * 0.5,    r1 * 0.866)) * w1;
  sum += sampleBlendedArt(tilePos + vec2(-r1 * 0.5,    r1 * 0.866)) * w1;
  sum += sampleBlendedArt(tilePos + vec2( r1 * 0.5,   -r1 * 0.866)) * w1;
  sum += sampleBlendedArt(tilePos + vec2(-r1 * 0.5,   -r1 * 0.866)) * w1;

  sum += sampleBlendedArt(tilePos + vec2( 0.0,         r2        )) * w2;
  sum += sampleBlendedArt(tilePos + vec2( 0.0,        -r2        )) * w2;
  sum += sampleBlendedArt(tilePos + vec2( r2 * 0.866,  r2 * 0.5  )) * w2;
  sum += sampleBlendedArt(tilePos + vec2(-r2 * 0.866,  r2 * 0.5  )) * w2;
  sum += sampleBlendedArt(tilePos + vec2( r2 * 0.866, -r2 * 0.5  )) * w2;
  sum += sampleBlendedArt(tilePos + vec2(-r2 * 0.866, -r2 * 0.5  )) * w2;

  float luma = dot(sum, vec3(0.2126, 0.7152, 0.0722));
  return mix(vec3(luma), sum, 1.24);
}

void main() {
  // Top-left CSS-point coordinates matching SkSL main(float2 p)
  vec2 p = vec2(gl_FragCoord.x / uScale, uSize.y - gl_FragCoord.y / uScale);
  vec2 uv = p / max(uSize, vec2(1.0));
  vec2 q = (p - uSize * 0.5) / uZoom + uSize * 0.5;

  // Compute wing blend weight ahead of displacement so center stays ultra-sharp
  // while outer liquid wings can ripple dramatically!
  float xEdge = min(clamp(uv.x, 0.0, 1.0), 1.0 - clamp(uv.x, 0.0, 1.0));
  float wingFactor = smoothstep(uMask.y + 0.08, uMask.x, xEdge);

  float causticGlow = 0.0;
  float auroraGlow = 0.0;

  if (uBackdropMode == 0) {
    // 0 = LIQUID WAVE: gentle fluid breathing in center + lush rippling ocean waves in wings
    vec3 lw = liquidWaveField(uv, uTime, uBloom);
    float centerAmp = uAmount.x * 0.45;
    float wingAmp = (uAmount.x * 2.4 + 26.0) * wingFactor;
    q += lw.xy * (centerAmp + wingAmp);

    // Secondary slow curl undertow
    vec2 curl = flowField(uv + uMapOffsetA, 0.13, 0.41);
    q += curl * (uAmount.y * (0.45 + 1.65 * wingFactor));

    // Specular liquid caustic glint across the rippled wings
    causticGlow = lw.z * (0.14 + 0.24 * uBloom) * (0.18 + 0.82 * wingFactor);
  } else if (uBackdropMode == 1) {
    // 1 = AURORA SILK: dreamy silk curtain flow across the entire backdrop
    vec2 dB = flowField(uv + uMapOffsetB, 0.67, 0.29);
    vec2 dA = flowField(uv + uMapOffsetA, 0.13, 0.41);
    q += dB * (uAmount.y * (0.65 + 1.5 * wingFactor));
    q += dA * (uAmount.x * (0.75 + 1.8 * wingFactor));
    float silkBand = pow(0.5 + 0.5 * sin(uv.x * 5.4 - uv.y * 2.8 + uTime * 0.72), 3.0);
    auroraGlow = silkBand * (0.12 + 0.16 * uBloom) * (0.25 + 0.75 * wingFactor);
  } else if (uBackdropMode == 2) {
    // 2 = BEAT PULSE: crisp artwork with concentric radial bass-ripple rings radiating outward
    vec2 fromCenter = (p - uSize * 0.5) / max(min(uSize.x, uSize.y), 1.0);
    float r = length(fromCenter);
    vec2 dir = fromCenter / max(r, 0.001);
    float ring = sin(r * 22.0 - uTime * 3.8) * exp(-abs(r - 0.58) * 2.4);
    float amp = (6.5 + uBloom * 22.0) * (0.18 + 0.82 * wingFactor);
    q += dir * ring * amp;
    causticGlow = max(0.0, ring) * (0.1 + 0.22 * uBloom) * wingFactor;
  }
  // 3 = PURE CRISP: zero displacement, razor-sharp studio framing

  float u = (q.x - (uSize.x - uSide) * 0.5) / uSide;
  float v = clamp((q.y - (uSize.y - uSide) * 0.5) / uSide, 0.0, 1.0);
  vec2 tilePos = vec2(u, v);

  vec3 rgb = sampleCrispCenter(tilePos, uSharpen * (1.0 - wingFactor * 0.85));

  if (uMask.z > 0.5) {
    float x = clamp(q.x / max(uSize.x, 1.0), 0.0, 1.0);
    float edge = min(x, 1.0 - x);
    float rawA = clamp((uMask.y - edge) / max(uMask.y - uMask.x, 0.0001), 0.0, 1.0);
    float a = smoothstep(0.0, 1.0, rawA);
    if (a > 0.001) {
      vec3 soft = sampleBlurredWings(tilePos, uBlurRadius);
      rgb = mix(rgb, soft, a);
    }
  }

  // Luminous specular caustic / silk sheen highlights tinted with the artwork's own colors
  if (causticGlow > 0.001) {
    vec3 highlightTint = mix(rgb * 1.4 + 0.14, vec3(1.0), 0.35);
    rgb = clamp(rgb + highlightTint * causticGlow, 0.0, 1.0);
  }
  if (auroraGlow > 0.001) {
    vec3 auraTint = mix(rgb * 1.35 + 0.08, vec3(0.85, 0.92, 1.0), 0.28);
    rgb = clamp(rgb + auraTint * auroraGlow, 0.0, 1.0);
  }

  // Cinematic OLED micro-contrast + gentle radial vignette
  vec3 graded = mix(rgb, smoothstep(0.0, 1.0, rgb), 0.14);
  float dist = length((uv - 0.5) * vec2(1.1, 1.0));
  float vig = mix(1.0, 0.68, smoothstep(0.28, 0.98, dist));
  vec3 finalRgb = graded * (1.0 - uDim) * vig;

  // Sub-pixel dither eliminates dark-gradient banding on OLED displays
  float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  fragColor = vec4(clamp(finalRgb + dither, 0.0, 1.0), 1.0);
}
`;

const BACKDROP_STYLE_INDEX: Record<BackdropStyle, number> = {
  liquid_wave: 0,
  aurora_silk: 1,
  vinyl_pulse: 2,
  pure_crisp: 3,
};

export interface MirroredArtParams {
  widthPts: number;
  heightPts: number;
  scale: number;
  time: number;
  bloom: number;
  motionActive: boolean;
  fullBleed: boolean;
  dim: number;
  crossfade: number;
  backdropStyle?: BackdropStyle;
}

export class MirroredArtRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private uniforms: Record<string, WebGLUniformLocation | null>;
  private texImg: WebGLTexture;
  private texPrev: WebGLTexture;
  private crop: [number, number, number, number] = [0, 0, 1, 1];
  private cropPrev: [number, number, number, number] = [0, 0, 1, 1];
  private hasSource = false;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'default',
    });
    if (!gl) {
      throw new Error('WebGL2 unavailable for MirroredArtBackdrop');
    }
    this.gl = gl;
    this.program = this.createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);

    const names = [
      'uImg',
      'uImgPrev',
      'uSize',
      'uScale',
      'uSide',
      'uCrop',
      'uCropPrev',
      'uMix',
      'uAmount',
      'uMask',
      'uMapOffsetA',
      'uMapOffsetB',
      'uDim',
      'uBlurRadius',
      'uZoom',
      'uTime',
      'uBloom',
      'uBackdropMode',
      'uSharpen',
    ];
    this.uniforms = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(this.program, n)]));

    this.texImg = this.createTexture(gl);
    this.texPrev = this.createTexture(gl);

    const dark = new Uint8Array([10, 10, 14, 255]);
    this.uploadRaw(gl, this.texImg, 1, 1, dark);
    this.uploadRaw(gl, this.texPrev, 1, 1, dark);
  }

  private createTexture(gl: WebGL2RenderingContext): WebGLTexture {
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create WebGL texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private uploadRaw(
    gl: WebGL2RenderingContext,
    tex: WebGLTexture,
    w: number,
    h: number,
    bytes: Uint8Array
  ): void {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  }

  private compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
    const s = gl.createShader(type);
    if (!s) throw new Error('Shader creation failed');
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(s);
      gl.deleteShader(s);
      throw new Error(`MirroredArt shader compile failed: ${log}`);
    }
    return s;
  }

  private createProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
    const vs = this.compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const p = gl.createProgram();
    if (!p) throw new Error('Program creation failed');
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      throw new Error(`MirroredArt shader link failed: ${log}`);
    }
    return p;
  }

  /**
   * Uploads a static artwork image or current video frame.
   * Static images get full WebGL2 trilinear mipmaps for crisp downscaling without shimmer;
   * live video frames use fast linear upload with zero mipmap overhead.
   */
  uploadSource(source: HTMLImageElement | HTMLVideoElement, swapForCrossfade = false): void {
    if (this.disposed) return;
    const isVideo = source instanceof HTMLVideoElement;
    const w = isVideo ? source.videoWidth : source.naturalWidth;
    const h = isVideo ? source.videoHeight : source.naturalHeight;
    if (w <= 0 || h <= 0) return;

    const { gl } = this;
    if (gl.isContextLost()) return;

    if (swapForCrossfade && this.hasSource) {
      const oldTex = this.texPrev;
      this.texPrev = this.texImg;
      this.texImg = oldTex;
      this.cropPrev = [...this.crop];
    }

    const side = Math.min(w, h);
    const sx = (w - side) * 0.5;
    const sy = (h - side) * 0.5;
    this.crop = [sx / w, sy / h, side / w, side / h];

    gl.bindTexture(gl.TEXTURE_2D, this.texImg);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (!isVideo) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }

    if (!this.hasSource) {
      gl.bindTexture(gl.TEXTURE_2D, this.texPrev);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      if (!isVideo) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      }
      this.cropPrev = [...this.crop];
    }

    this.hasSource = true;
  }

  render(p: MirroredArtParams): void {
    if (this.disposed) return;
    const { gl } = this;
    if (gl.isContextLost()) return;

    // Full native HiDPI up to 2.0x DPR in full-screen for maximum artwork sharpness
    const renderScale = p.fullBleed ? Math.min(p.scale, 2.0) : Math.min(p.scale, 1.0);
    const pixelW = Math.max(1, Math.round(p.widthPts * renderScale));
    const pixelH = Math.max(1, Math.round(p.heightPts * renderScale));
    if (gl.canvas.width !== pixelW || gl.canvas.height !== pixelH) {
      gl.canvas.width = pixelW;
      gl.canvas.height = pixelH;
    }

    gl.viewport(0, 0, pixelW, pixelH);
    gl.useProgram(this.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texImg);
    gl.uniform1i(this.uniforms.uImg, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texPrev);
    gl.uniform1i(this.uniforms.uImgPrev, 1);

    const side = p.fullBleed
      ? Math.max(p.heightPts, 1)
      : Math.max(p.heightPts * 1.08, p.widthPts * 0.52);

    const mode = p.motionActive ? (p.backdropStyle ?? 'liquid_wave') : 'pure_crisp';
    const bloomLift = 1.0 + p.bloom * 0.36;
    const warpA = p.fullBleed
      ? (p.motionActive ? 11.5 : 0.0) * bloomLift
      : 132.0 * (p.motionActive ? 1.0 : 0.45) * bloomLift;
    const warpB = p.fullBleed
      ? (p.motionActive ? 7.5 : 0.0) * bloomLift
      : 86.0 * (p.motionActive ? 1.0 : 0.45) * bloomLift;

    const maskSolid = p.fullBleed ? 0.04 : 0.34;
    const maskClear = p.fullBleed ? 0.25 : 0.56;
    const blurRadius = p.fullBleed ? 0.064 : 0.11;
    const zoom =
      p.motionActive && mode !== 'pure_crisp'
        ? 1.016 + Math.sin(p.time * 0.34) * 0.011 + p.bloom * 0.014
        : 1.0;

    gl.uniform2f(this.uniforms.uSize, p.widthPts, p.heightPts);
    gl.uniform1f(this.uniforms.uScale, renderScale);
    gl.uniform1f(this.uniforms.uSide, side);
    gl.uniform4f(this.uniforms.uCrop, this.crop[0], this.crop[1], this.crop[2], this.crop[3]);
    gl.uniform4f(
      this.uniforms.uCropPrev,
      this.cropPrev[0],
      this.cropPrev[1],
      this.cropPrev[2],
      this.cropPrev[3]
    );
    gl.uniform1f(this.uniforms.uMix, Math.max(0, Math.min(1, p.crossfade)));
    gl.uniform2f(this.uniforms.uAmount, warpA, warpB);
    gl.uniform3f(this.uniforms.uMask, maskSolid, maskClear, this.hasSource ? 1.0 : 0.0);
    gl.uniform2f(this.uniforms.uMapOffsetA, p.time * 0.014, p.time * 0.009);
    gl.uniform2f(this.uniforms.uMapOffsetB, -p.time * 0.011, p.time * 0.013);
    gl.uniform1f(this.uniforms.uDim, p.dim);
    gl.uniform1f(this.uniforms.uBlurRadius, blurRadius);
    gl.uniform1f(this.uniforms.uZoom, zoom);
    gl.uniform1f(this.uniforms.uTime, p.time);
    gl.uniform1f(this.uniforms.uBloom, p.bloom);
    gl.uniform1i(this.uniforms.uBackdropMode, BACKDROP_STYLE_INDEX[mode]);
    gl.uniform1f(this.uniforms.uSharpen, p.fullBleed ? 0.28 : 0.0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const { gl } = this;
    gl.deleteTexture(this.texImg);
    gl.deleteTexture(this.texPrev);
    gl.deleteProgram(this.program);
  }
}

/** Pure CPU reference helpers mirroring MirroredArtView SkSL for deterministic unit tests */
export function mirroredTileU(u: number): number {
  const tile = Math.floor(u);
  const f = u - tile;
  const mod2 = ((tile % 2) + 2) % 2;
  return mod2 !== 0 ? 1 - f : f;
}

export function edgeMaskAlpha(qX: number, width: number, solid: number, clear: number): number {
  const x = Math.max(0, Math.min(1, qX / width));
  const edge = Math.min(x, 1 - x);
  return Math.max(0, Math.min(1, (clear - edge) / Math.max(clear - solid, 0.0001)));
}
