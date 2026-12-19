/**
 * WebGL2 (GLSL ES 3.00) port of Lumn's MirroredArtView SkSL shader recovered
 * from ARKProprietary.Lumn v1.1.2.0 (Lumn.exe).
 *
 * Preserves the exact displacement & 3-tile horizontal mirror model:
 *  - Dual flow-field warp (mapB then mapA, rg = shift, 0.5 = none)
 *  - Centered square crop with alternating horizontally mirrored side tiles
 *  - Smooth edge blend into a blurred 3-tile strip (soft) via mask.xyz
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

uniform sampler2D uImg;      // source artwork or motion video frame
uniform sampler2D uSoft;     // blurred three-tile mirrored strip
uniform sampler2D uMapA;     // flow field A: rg = shift, 0.5 = none
uniform sampler2D uMapB;     // flow field B: rg = shift, 0.5 = none

uniform vec2  uSize;         // viewport size in CSS points
uniform float uScale;        // device pixel ratio
uniform float uSide;         // center tile side in CSS points
uniform vec4  uCrop;         // centered square in normalized texture coords: x, y, w, h
uniform vec2  uAmount;       // warp A, warp B in view units
uniform vec3  uMask;         // solid, clear (fractions of width from each edge), on
uniform vec2  uMapOffsetA;   // slow animated drift UV offset for flow field A
uniform vec2  uMapOffsetB;   // slow animated drift UV offset for flow field B
uniform float uDim;          // subtle ambient dimming for foreground legibility (0..1)

out vec4 fragColor;

void main() {
  // Top-left CSS-point coordinates matching SkSL main(float2 p)
  vec2 p = vec2(gl_FragCoord.x / uScale, uSize.y - gl_FragCoord.y / uScale);
  vec2 q = p;

  if (uAmount.y != 0.0) {
    vec2 d = texture(uMapB, fract(q / uSize + uMapOffsetB)).rg - 0.5;
    q += d * uAmount.y;
  }
  if (uAmount.x != 0.0) {
    vec2 d = texture(uMapA, fract(q / uSize + uMapOffsetA)).rg - 0.5;
    q += d * uAmount.x;
  }

  float u = (q.x - (uSize.x - uSide) * 0.5) / uSide;
  float v = clamp((q.y - (uSize.y - uSide) * 0.5) / uSide, 0.0, 1.0);
  float tile = floor(u);
  float f = u - tile;
  if (mod(tile, 2.0) != 0.0) {
    f = 1.0 - f;
  }

  vec4 c = texture(uImg, uCrop.xy + vec2(f, v) * uCrop.zw);

  if (uMask.z > 0.5) {
    float x = clamp(q.x / uSize.x, 0.0, 1.0);
    float edge = min(x, 1.0 - x);
    float a = clamp((uMask.y - edge) / max(uMask.y - uMask.x, 0.0001), 0.0, 1.0);
    float su = clamp((u + 1.0) / 3.0, 0.0, 1.0);
    vec4 s = texture(uSoft, vec2(su, v));
    c = mix(c, s, a);
  }

  // Gentle contrast/saturation polish + subtle radial vignette matching Lumn Dashboard
  vec2 uv = p / max(uSize, vec2(1.0));
  float dist = length((uv - 0.5) * vec2(1.15, 1.0));
  float vig = mix(1.0, 0.62, smoothstep(0.22, 0.95, dist));
  vec3 rgb = c.rgb * (1.0 - uDim) * vig;
  fragColor = vec4(rgb, 1.0);
}
`;

export interface MirroredArtParams {
  widthPts: number;
  heightPts: number;
  scale: number;
  time: number;
  bloom: number;
  motionActive: boolean;
  fullBleed: boolean;
  dim: number;
}

/** Generates a seamless tileable 2D displacement map (rg = shift around 0.5). */
function createFlowFieldBytes(size: number, seedA: number, seedB: number): Uint8Array {
  const bytes = new Uint8Array(size * size * 4);
  const twoPi = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      // Divergence-free curl-like harmonic flow so edges wrap seamlessly
      const dx =
        0.24 * Math.sin(twoPi * (nx + seedA)) * Math.cos(twoPi * (ny + seedB)) +
        0.15 * Math.cos(twoPi * (2 * ny - nx + seedB)) +
        0.09 * Math.sin(twoPi * (2 * nx + ny + seedA * 1.7));
      const dy =
        -0.24 * Math.cos(twoPi * (nx + seedA)) * Math.sin(twoPi * (ny + seedB)) +
        0.15 * Math.sin(twoPi * (2 * nx - ny + seedA)) +
        0.09 * Math.cos(twoPi * (nx + 2 * ny + seedB * 1.3));

      const r = Math.max(0, Math.min(255, Math.round((0.5 + dx) * 255)));
      const g = Math.max(0, Math.min(255, Math.round((0.5 + dy) * 255)));
      const idx = (y * size + x) * 4;
      bytes[idx] = r;
      bytes[idx + 1] = g;
      bytes[idx + 2] = 128;
      bytes[idx + 3] = 255;
    }
  }
  return bytes;
}

export class MirroredArtRenderer {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private uniforms: Record<string, WebGLUniformLocation | null>;
  private texImg: WebGLTexture;
  private texSoft: WebGLTexture;
  private texMapA: WebGLTexture;
  private texMapB: WebGLTexture;
  private softCanvas: HTMLCanvasElement;
  private softCtx: CanvasRenderingContext2D | null;
  private crop: [number, number, number, number] = [0, 0, 1, 1];
  private hasSource = false;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
    if (!gl) {
      throw new Error('WebGL2 unavailable for MirroredArtBackdrop');
    }
    this.gl = gl;
    this.program = this.createProgram(gl, VERTEX_SHADER, FRAGMENT_SHADER);

    const names = [
      'uImg',
      'uSoft',
      'uMapA',
      'uMapB',
      'uSize',
      'uScale',
      'uSide',
      'uCrop',
      'uAmount',
      'uMask',
      'uMapOffsetA',
      'uMapOffsetB',
      'uDim',
    ];
    this.uniforms = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(this.program, n)]));

    this.texImg = this.createTexture(gl, gl.CLAMP_TO_EDGE);
    this.texSoft = this.createTexture(gl, gl.CLAMP_TO_EDGE);
    this.texMapA = this.createTexture(gl, gl.REPEAT);
    this.texMapB = this.createTexture(gl, gl.REPEAT);

    // Initialize source textures with a dark fallback pixel
    const dark = new Uint8Array([10, 10, 14, 255]);
    this.uploadRaw(gl, this.texImg, 1, 1, dark);
    this.uploadRaw(gl, this.texSoft, 1, 1, dark);

    // Populate seamless flow fields mapA & mapB
    const mapSize = 128;
    this.uploadRaw(gl, this.texMapA, mapSize, mapSize, createFlowFieldBytes(mapSize, 0.13, 0.41));
    this.uploadRaw(gl, this.texMapB, mapSize, mapSize, createFlowFieldBytes(mapSize, 0.67, 0.29));

    // Offscreen 3-tile horizontally mirrored blurred strip (192 x 64 for fast GPU-safe video updates)
    this.softCanvas = document.createElement('canvas');
    this.softCanvas.width = 192;
    this.softCanvas.height = 64;
    this.softCtx = this.softCanvas.getContext('2d');
  }

  private createTexture(gl: WebGL2RenderingContext, wrap: number): WebGLTexture {
    const tex = gl.createTexture();
    if (!tex) throw new Error('Failed to create WebGL texture');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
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

  /** Uploads a static artwork image or current video frame + rebuilds the blurred 3-tile strip. */
  uploadSource(source: HTMLImageElement | HTMLVideoElement, rebuildSoft = true): void {
    if (this.disposed) return;
    const w = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const h = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    if (w <= 0 || h <= 0) return;

    const side = Math.min(w, h);
    const sx = (w - side) * 0.5;
    const sy = (h - side) * 0.5;
    this.crop = [sx / w, sy / h, side / w, side / h];

    const { gl } = this;
    if (gl.isContextLost()) return;
    gl.bindTexture(gl.TEXTURE_2D, this.texImg);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

    if (rebuildSoft && this.softCtx) {
      const ctx = this.softCtx;
      const tile = 64;
      ctx.save();
      ctx.clearRect(0, 0, tile * 3, tile);
      ctx.filter = 'blur(9px) saturate(1.24)';
      // Left mirrored tile
      ctx.save();
      ctx.translate(tile, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(source, sx, sy, side, side, 0, 0, tile, tile);
      ctx.restore();
      // Center tile
      ctx.drawImage(source, sx, sy, side, side, tile, 0, tile, tile);
      // Right mirrored tile
      ctx.save();
      ctx.translate(tile * 3, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(source, sx, sy, side, side, 0, 0, tile, tile);
      ctx.restore();
      ctx.restore();

      gl.bindTexture(gl.TEXTURE_2D, this.texSoft);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.softCanvas);
    }

    this.hasSource = true;
  }

  render(p: MirroredArtParams): void {
    if (this.disposed) return;
    const { gl } = this;
    if (gl.isContextLost()) return;
    // Full-bleed crisp art uses up to 1.5x DPR; soft atmospheric mode uses 1.0x
    const renderScale = p.fullBleed ? Math.min(p.scale, 1.5) : Math.min(p.scale, 1.0);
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
    gl.bindTexture(gl.TEXTURE_2D, this.texSoft);
    gl.uniform1i(this.uniforms.uSoft, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texMapA);
    gl.uniform1i(this.uniforms.uMapA, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.texMapB);
    gl.uniform1i(this.uniforms.uMapB, 3);

    // Full-bleed mode matches macOS Lumn artwork-cyan.webp: razor-sharp centered square + softly blurred mirrored wings
    const side = p.fullBleed
      ? Math.max(p.heightPts, 1)
      : Math.max(p.heightPts * 1.08, p.widthPts * 0.52);

    const bloomLift = 1.0 + p.bloom * 0.35;
    const warpA = p.fullBleed
      ? (p.motionActive ? 14.0 : 0.0) * bloomLift
      : 140.0 * (p.motionActive ? 1.0 : 0.45) * bloomLift;
    const warpB = p.fullBleed
      ? (p.motionActive ? 9.0 : 0.0) * bloomLift
      : 92.0 * (p.motionActive ? 1.0 : 0.45) * bloomLift;

    const maskSolid = p.fullBleed ? 0.04 : 0.34;
    const maskClear = p.fullBleed ? 0.22 : 0.56;

    gl.uniform2f(this.uniforms.uSize, p.widthPts, p.heightPts);
    gl.uniform1f(this.uniforms.uScale, renderScale);
    gl.uniform1f(this.uniforms.uSide, side);
    gl.uniform4f(this.uniforms.uCrop, this.crop[0], this.crop[1], this.crop[2], this.crop[3]);
    gl.uniform2f(this.uniforms.uAmount, warpA, warpB);
    gl.uniform3f(this.uniforms.uMask, maskSolid, maskClear, this.hasSource ? 1.0 : 0.0);
    gl.uniform2f(this.uniforms.uMapOffsetA, (p.time * 0.016) % 1, (p.time * 0.01) % 1);
    gl.uniform2f(this.uniforms.uMapOffsetB, (-p.time * 0.012) % 1, (p.time * 0.014) % 1);
    gl.uniform1f(this.uniforms.uDim, p.dim);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const { gl } = this;
    gl.deleteTexture(this.texImg);
    gl.deleteTexture(this.texSoft);
    gl.deleteTexture(this.texMapA);
    gl.deleteTexture(this.texMapB);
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
