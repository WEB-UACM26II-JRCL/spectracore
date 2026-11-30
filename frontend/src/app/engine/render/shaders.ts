const COLORMAP_GLSL = `
vec3 colormapInferno(float t) {
  vec3 c0 = vec3(0.001, 0.000, 0.014);
  vec3 c1 = vec3(0.341, 0.062, 0.429);
  vec3 c2 = vec3(0.735, 0.215, 0.330);
  vec3 c3 = vec3(0.978, 0.557, 0.035);
  vec3 c4 = vec3(0.988, 0.998, 0.645);
  if (t < 0.25) return mix(c0, c1, t * 4.0);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) * 4.0);
  if (t < 0.75) return mix(c2, c3, (t - 0.50) * 4.0);
  return mix(c3, c4, (t - 0.75) * 4.0);
}

vec3 colormapViridis(float t) {
  vec3 c0 = vec3(0.267, 0.005, 0.329);
  vec3 c1 = vec3(0.229, 0.322, 0.545);
  vec3 c2 = vec3(0.128, 0.566, 0.551);
  vec3 c3 = vec3(0.369, 0.789, 0.383);
  vec3 c4 = vec3(0.993, 0.906, 0.144);
  if (t < 0.25) return mix(c0, c1, t * 4.0);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) * 4.0);
  if (t < 0.75) return mix(c2, c3, (t - 0.50) * 4.0);
  return mix(c3, c4, (t - 0.75) * 4.0);
}

vec3 colormapMagma(float t) {
  vec3 c0 = vec3(0.001, 0.000, 0.014);
  vec3 c1 = vec3(0.316, 0.071, 0.485);
  vec3 c2 = vec3(0.716, 0.215, 0.475);
  vec3 c3 = vec3(0.987, 0.535, 0.382);
  vec3 c4 = vec3(0.987, 0.991, 0.749);
  if (t < 0.25) return mix(c0, c1, t * 4.0);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) * 4.0);
  if (t < 0.75) return mix(c2, c3, (t - 0.50) * 4.0);
  return mix(c3, c4, (t - 0.75) * 4.0);
}

vec3 applyColormap(float t, int mode) {
  float x = clamp(t, 0.0, 1.0);
  if (mode == 1) return colormapViridis(x);
  if (mode == 2) return colormapMagma(x);
  return colormapInferno(x);
}
`;

export const SPEC_2D_VS = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
out vec2 v_uv;
void main() {
  vec2 p = POS[gl_VertexID];
  v_uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

export const SPEC_2D_FS = `#version 300 es
precision highp float;
uniform sampler2D u_specTex;
uniform ivec2 u_texSize;
uniform float u_minDb;
uniform float u_maxDb;
uniform int u_logScale;
uniform int u_colormap;
uniform float u_sampleRate;
in vec2 v_uv;
out vec4 fragColor;

${COLORMAP_GLSL}

float sampleBilinear(vec2 uv) {
  vec2 coord = uv * vec2(u_texSize - ivec2(1));
  ivec2 p0 = clamp(ivec2(floor(coord)), ivec2(0), u_texSize - ivec2(1));
  ivec2 p1 = min(p0 + ivec2(1), u_texSize - ivec2(1));
  vec2 f = fract(coord);
  float v00 = texelFetch(u_specTex, p0, 0).r;
  float v10 = texelFetch(u_specTex, ivec2(p1.x, p0.y), 0).r;
  float v01 = texelFetch(u_specTex, ivec2(p0.x, p1.y), 0).r;
  float v11 = texelFetch(u_specTex, p1, 0).r;
  return mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
}

void main() {
  float nyquist = max(1000.0, u_sampleRate * 0.5);
  float freqNorm = v_uv.y;
  if (u_logScale == 1) {
    float minHz = 20.0;
    float hz = minHz * pow(nyquist / minHz, v_uv.y);
    freqNorm = clamp(hz / nyquist, 0.0, 1.0);
  }
  float db = sampleBilinear(vec2(v_uv.x, freqNorm));
  float norm = (db - u_minDb) / max(1.0, u_maxDb - u_minDb);
  vec3 col = applyColormap(norm, u_colormap);
  fragColor = vec4(col, 1.0);
}
`;

export const SPEC_3D_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_gridUv;
uniform mat4 u_mvp;
uniform sampler2D u_specTex;
uniform ivec2 u_texSize;
uniform float u_minDb;
uniform float u_maxDb;
uniform int u_logScale;
uniform float u_sampleRate;
out float v_norm;
out vec2 v_uv;

void main() {
  float nyquist = max(1000.0, u_sampleRate * 0.5);
  float freqNorm = a_gridUv.y;
  if (u_logScale == 1) {
    float minHz = 20.0;
    float hz = minHz * pow(nyquist / minHz, a_gridUv.y);
    freqNorm = clamp(hz / nyquist, 0.0, 1.0);
  }
  ivec2 tc = clamp(ivec2(vec2(a_gridUv.x, freqNorm) * vec2(u_texSize - ivec2(1))), ivec2(0), u_texSize - ivec2(1));
  float db = texelFetch(u_specTex, tc, 0).r;
  float norm = clamp((db - u_minDb) / max(1.0, u_maxDb - u_minDb), 0.0, 1.0);
  v_norm = norm;
  v_uv = a_gridUv;

  float x = (a_gridUv.x - 0.5) * 3.4;
  float z = (0.5 - a_gridUv.y) * 2.2;
  float y = norm * 0.95 - 0.35;
  gl_Position = u_mvp * vec4(x, y, z, 1.0);
}
`;

export const SPEC_3D_FS = `#version 300 es
precision highp float;
uniform int u_colormap;
in float v_norm;
in vec2 v_uv;
out vec4 fragColor;

${COLORMAP_GLSL}

void main() {
  vec3 base = applyColormap(v_norm, u_colormap);
  float gx = smoothstep(0.94, 1.0, abs(fract(v_uv.x * 16.0) * 2.0 - 1.0));
  float gy = smoothstep(0.94, 1.0, abs(fract(v_uv.y * 10.0) * 2.0 - 1.0));
  float grid = max(gx, gy) * 0.14;
  vec3 col = mix(base, vec3(0.92, 0.96, 1.0), grid);
  fragColor = vec4(col, 1.0);
}
`;
