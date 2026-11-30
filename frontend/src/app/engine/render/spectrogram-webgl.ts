import { lookAt, multiplyMat4, perspective } from './mat4';
import { SPEC_2D_FS, SPEC_2D_VS, SPEC_3D_FS, SPEC_3D_VS } from './shaders';

export type ColormapMode = 0 | 1 | 2; // 0: Inferno, 1: Viridis, 2: Magma
export type ViewMode = '2d' | '3d';

export interface SpectrogramRenderConfig {
  viewMode: ViewMode;
  logScale: boolean;
  colormap: ColormapMode;
  minDb: number;
  maxDb: number;
  sampleRate: number;
}

export class SpectrogramWebGLRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly prog2d: WebGLProgram;
  private readonly prog3d: WebGLProgram;
  private readonly vao2d: WebGLVertexArrayObject;
  private readonly vao3d: WebGLVertexArrayObject;
  private readonly indexCount3d: number;
  private readonly specTex: WebGLTexture;

  private texWidth = 1;
  private texHeight = 1;
  private yaw = -0.65;
  private pitch = 0.58;
  private distance = 3.2;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: false });
    if (!gl) {
      throw new Error('WebGL2 is not supported in this browser');
    }
    this.gl = gl;

    this.prog2d = this.createProgram(SPEC_2D_VS, SPEC_2D_FS);
    this.prog3d = this.createProgram(SPEC_3D_VS, SPEC_3D_FS);
    this.vao2d = gl.createVertexArray()!;

    const mesh = this.createWaterfallMesh(160, 96);
    this.vao3d = mesh.vao;
    this.indexCount3d = mesh.indexCount;

    this.specTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.specTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([-120]));
  }

  uploadSpectrogram(data: Float32Array, numFrames: number, numBins: number): void {
    const gl = this.gl;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    const stride = Math.max(1, Math.ceil(numFrames / maxTex));
    const outFrames = Math.max(1, Math.floor(numFrames / stride));
    const outBins = Math.min(numBins, maxTex);

    // Transpone [frame][bin] -> textura [x=frame, y=bin]
    const texData = new Float32Array(outFrames * outBins);
    for (let f = 0; f < outFrames; f++) {
      const srcBase = f * stride * numBins;
      for (let b = 0; b < outBins; b++) {
        texData[b * outFrames + f] = data[srcBase + b];
      }
    }

    this.texWidth = outFrames;
    this.texHeight = outBins;
    gl.bindTexture(gl.TEXTURE_2D, this.specTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, outFrames, outBins, 0, gl.RED, gl.FLOAT, texData);
  }

  orbit(deltaX: number, deltaY: number): void {
    this.yaw -= deltaX * 0.008;
    this.pitch = Math.max(0.18, Math.min(1.35, this.pitch + deltaY * 0.008));
  }

  zoom(delta: number): void {
    this.distance = Math.max(1.8, Math.min(6.0, this.distance + delta * 0.002));
  }

  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(config: SpectrogramRenderConfig): void {
    this.resize();
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.04, 0.05, 0.08, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.specTex);

    if (config.viewMode === '2d') {
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.prog2d);
      gl.uniform1i(gl.getUniformLocation(this.prog2d, 'u_specTex'), 0);
      gl.uniform2i(gl.getUniformLocation(this.prog2d, 'u_texSize'), this.texWidth, this.texHeight);
      gl.uniform1f(gl.getUniformLocation(this.prog2d, 'u_minDb'), config.minDb);
      gl.uniform1f(gl.getUniformLocation(this.prog2d, 'u_maxDb'), config.maxDb);
      gl.uniform1i(gl.getUniformLocation(this.prog2d, 'u_logScale'), config.logScale ? 1 : 0);
      gl.uniform1i(gl.getUniformLocation(this.prog2d, 'u_colormap'), config.colormap);
      gl.uniform1f(gl.getUniformLocation(this.prog2d, 'u_sampleRate'), config.sampleRate);

      gl.bindVertexArray(this.vao2d);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }

    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.prog3d);

    const aspect = this.canvas.width / Math.max(1, this.canvas.height);
    const proj = perspective(Math.PI / 4, aspect, 0.1, 25);
    const eye: [number, number, number] = [
      this.distance * Math.cos(this.pitch) * Math.sin(this.yaw),
      this.distance * Math.sin(this.pitch),
      this.distance * Math.cos(this.pitch) * Math.cos(this.yaw),
    ];
    const view = lookAt(eye, [0, 0.05, 0], [0, 1, 0]);
    const mvp = multiplyMat4(proj, view);

    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog3d, 'u_mvp'), false, mvp);
    gl.uniform1i(gl.getUniformLocation(this.prog3d, 'u_specTex'), 0);
    gl.uniform2i(gl.getUniformLocation(this.prog3d, 'u_texSize'), this.texWidth, this.texHeight);
    gl.uniform1f(gl.getUniformLocation(this.prog3d, 'u_minDb'), config.minDb);
    gl.uniform1f(gl.getUniformLocation(this.prog3d, 'u_maxDb'), config.maxDb);
    gl.uniform1i(gl.getUniformLocation(this.prog3d, 'u_logScale'), config.logScale ? 1 : 0);
    gl.uniform1i(gl.getUniformLocation(this.prog3d, 'u_colormap'), config.colormap);
    gl.uniform1f(gl.getUniformLocation(this.prog3d, 'u_sampleRate'), config.sampleRate);

    gl.bindVertexArray(this.vao3d);
    gl.drawElements(gl.TRIANGLES, this.indexCount3d, gl.UNSIGNED_INT, 0);
  }

  dispose(): void {
    const gl = this.gl;
    gl.deleteTexture(this.specTex);
    gl.deleteVertexArray(this.vao2d);
    gl.deleteVertexArray(this.vao3d);
    gl.deleteProgram(this.prog2d);
    gl.deleteProgram(this.prog3d);
  }

  private createWaterfallMesh(cols: number, rows: number): { vao: WebGLVertexArrayObject; indexCount: number } {
    const gl = this.gl;
    const verts = new Float32Array((cols + 1) * (rows + 1) * 2);
    let ptr = 0;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      for (let c = 0; c <= cols; c++) {
        verts[ptr++] = c / cols;
        verts[ptr++] = v;
      }
    }

    const indices = new Uint32Array(cols * rows * 6);
    let iptr = 0;
    const stride = cols + 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i0 = r * stride + c;
        const i1 = i0 + 1;
        const i2 = i0 + stride;
        const i3 = i2 + 1;
        indices[iptr++] = i0;
        indices[iptr++] = i1;
        indices[iptr++] = i2;
        indices[iptr++] = i1;
        indices[iptr++] = i3;
        indices[iptr++] = i2;
      }
    }

    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);

    const vbo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    return { vao, indexCount: indices.length };
  }

  private createProgram(vsSource: string, fsSource: string): WebGLProgram {
    const gl = this.gl;
    const vs = this.compileShader(gl.VERTEX_SHADER, vsSource);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSource);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`WebGL2 link error: ${gl.getProgramInfoLog(prog)}`);
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return prog;
  }

  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(`GLSL compile error: ${gl.getShaderInfoLog(shader)}`);
    }
    return shader;
  }
}
