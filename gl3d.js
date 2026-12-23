// Small WebGL2 toolkit shared by the 3D controller and the 3D game: matrices, quaternions,
// meshes and one lit shader. No library, nothing to download.
(function () {
  'use strict';
  // Column-major 4x4 matrices
  const M = {
    id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    mul(...ms) {
      return ms.reduce((a, b) => {
        const o = new Float32Array(16);
        for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
        return o;
      });
    },
    move(x, y, z) { const m = M.id(); m[12] = x; m[13] = y; m[14] = z; return m; },
    scale(x, y = x, z = x) { const m = M.id(); m[0] = x; m[5] = y; m[10] = z; return m; },
    rot(x, y, z, a) { return M.fromQuat(Q.axis(x, y, z, a)); },
    persp(fov, asp, n, f) {
      const m = new Float32Array(16), k = 1 / Math.tan(fov / 2);
      m[0] = k / asp; m[5] = k; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f);
      return m;
    },
    fromQuat([x, y, z, w]) {
      return new Float32Array([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
        2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1]);
    },
  };
  const Q = {
    axis(x, y, z, a) { const l = Math.hypot(x, y, z) || 1, s = Math.sin(a / 2) / l; return [x * s, y * s, z * s, Math.cos(a / 2)]; },
    mul: ([a, b, c, d], [e, f, g, h]) => [d * e + a * h + b * g - c * f, d * f - a * g + b * h + c * e, d * g + a * f - b * e + c * h, d * h - a * e - b * f - c * g],
    norm(q) { const l = Math.hypot(...q) || 1; return q.map(v => v / l); },
    turn(q, v) { const r = Q.mul(Q.mul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]); return r.slice(0, 3); },
  };

  const VS = `#version 300 es
  in vec3 aP; in vec3 aN; in vec2 aT; uniform mat4 uV, uM; centroid out vec3 vN, vP; centroid out vec2 vT;
  void main() { vec4 w = uM * vec4(aP, 1.); vP = w.xyz; vN = mat3(uM) * aN; vT = aT; gl_Position = uV * w; }`;
  // uMode: 0 plain colour, 1 textured, 2 plain colour cut out by the texture's alpha, 3 tunnel wall,
  // 4 studio light with the baked occlusion in vT.x (uShine: 0 matt to 1 glossy)
  const FS = `#version 300 es
  precision highp float; centroid in vec3 vN, vP; centroid in vec2 vT; out vec4 o;
  uniform vec4 uC; uniform vec3 uEye, uFog; uniform float uEmit, uFogD, uShine, uShift; uniform int uMode; uniform sampler2D uT;
  void main() {
    vec4 c = uC; float cut = 1.;
    if (uMode == 1 || uMode == 2) { vec4 t = texture(uT, vT); cut = clamp((t.a - (uMode == 2 ? .85 : .5)) / max(fwidth(t.a), 1e-4) + .5, 0., 1.); if (cut < .05) discard; if (uMode == 1) c = vec4(t.rgb / max(t.a, .01), 1.); }
    float d = length(vP - uEye);
    vec3 col;
    if (uMode == 3) {
      vec2 g = vec2(vT.x * 24., (vT.y + uShift));
      vec2 w = fwidth(g) * 1.1, l = smoothstep(w + .016, vec2(.008), abs(fract(g - .5) - .5));
      col = uFog + uC.rgb * (max(l.x, l.y) * .75 + .05);
    } else if (uMode == 4) {
      vec3 n = normalize(vN), e = normalize(uEye - vP); float ao = vT.x, nv = max(dot(n, e), 0.);
      vec3 K = normalize(vec3(-.5, .95, .45)), F = normalize(vec3(.9, .35, .5)), base = c.rgb * c.rgb;
      vec3 li = mix(vec3(.1, .115, .16), vec3(.36, .39, .45), n.y * .5 + .5) * ao;
      li += vec3(.78, .75, .7) * max(dot(n, K), 0.) * mix(1., ao, .55) + vec3(.14, .19, .3) * max(dot(n, F), 0.) * ao;
      float g = mix(12., 90., uShine), sk = pow(max(dot(n, normalize(K + e)), 0.), g) * mix(.1, .75, uShine), fr = pow(1. - nv, 4.);
      vec3 rf = reflect(-e, n); float win = smoothstep(.55, .9, rf.y) * smoothstep(.75, .2, abs(rf.x + .15)) * uShine * .16;
      col = mix(base * li, base * 1.6, uEmit) + (sk + win + fr * vec3(.24, .29, .4) * (.35 + uShine)) * ao * (1. - uEmit);
      col = sqrt(col / (1. + col * .12));
    } else {
      vec3 n = normalize(vN), e = normalize(uEye - vP); if (dot(n, e) < 0.) n = -n;
      vec3 L = normalize(vec3(-.35, .9, .55));
      float df = max(dot(n, L), 0.), sp = pow(max(dot(n, normalize(L + e)), 0.), 40.) * uShine;
      col = c.rgb * mix(.42 + .62 * df + .16 * max(dot(n, vec3(.8, .1, .5)), 0.), 1., uEmit) + sp;
    }
    if (uFogD > 0.) col = mix(col, uFog, 1. - exp(-pow(d / uFogD, 2.)));
    o = vec4(col * c.a, c.a * cut);
  }`;

  function create(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) return null;
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    let p, U;
    function setup() {
      p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
      ['aP', 'aN', 'aT'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
      gl.linkProgram(p); gl.useProgram(p);
      U = {}; for (const n of ['uV', 'uM', 'uC', 'uEye', 'uFog', 'uEmit', 'uFogD', 'uShine', 'uShift', 'uMode', 'uT']) U[n] = gl.getUniformLocation(p, n);
      gl.enable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    setup();
    return {
      gl,
      mesh({ p: P, n: N, t: T, i: I }) {
        const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
        [[P, 3], [N, 3], [T || new Float32Array(P.length / 3 * 2), 2]].forEach(([d, k], i) => {
          gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
          gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, k, gl.FLOAT, false, 0, 0);
        });
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(I), gl.STATIC_DRAW);
        return { vao, n: I.length };
      },
      begin(viewProj, eye, { fog = [0, 0, 0], fogDist = 0, clear = null, maxDpr = 2 } = {}) {
        const r = Math.min(window.devicePixelRatio || 1, maxDpr), w = Math.round(canvas.clientWidth * r), h = Math.round(canvas.clientHeight * r);
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        gl.viewport(0, 0, w, h);
        gl.clearColor(...(clear ? [...clear, 1] : [0, 0, 0, 0])); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.uniformMatrix4fv(U.uV, false, viewProj); gl.uniform3fv(U.uEye, eye); gl.uniform3fv(U.uFog, fog); gl.uniform1f(U.uFogD, fogDist);
      },
      draw(mesh, model, color, { emit = 0, shine = 0.15, mode = 0, tex = null, shift = 0 } = {}) {
        const a = color[3] == null ? 1 : color[3];
        if (a < 1) { gl.enable(gl.BLEND); gl.depthMask(false); }
        gl.uniformMatrix4fv(U.uM, false, model); gl.uniform4f(U.uC, color[0], color[1], color[2], a);
        gl.uniform1f(U.uEmit, emit); gl.uniform1f(U.uShine, shine); gl.uniform1f(U.uShift, shift); gl.uniform1i(U.uMode, mode);
        // outlines cut from a picture: smoothed by the multisampling
        if (mode === 1 || mode === 2) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); else gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        if (tex) gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.bindVertexArray(mesh.vao); gl.drawElements(gl.TRIANGLES, mesh.n, gl.UNSIGNED_INT, 0);
        if (a < 1) { gl.disable(gl.BLEND); gl.depthMask(true); }
      },
      texture(src, old) {
        const t = old || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
      },
    };
  }

  // Shapes. Grid of nu x nv quads through f(u, v) = [x, y, z], smooth normals
  function surface(nu, nv, f, uv) {
    const p = [], n = [], t = [], i = [], e = 1e-3;
    for (let b = 0; b <= nv; b++) for (let a = 0; a <= nu; a++) {
      const u = a / nu, v = b / nv, c = f(u, v);
      const du = f(u + e, v).map((x, k) => x - f(u - e, v)[k]), dv = f(u, v + e).map((x, k) => x - f(u, v - e)[k]);
      const m = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]], l = Math.hypot(...m) || 1;
      p.push(...c); n.push(...m.map(x => x / l)); t.push(...(uv ? uv(u, v) : [u, v]));
      if (a < nu && b < nv) { const k = b * (nu + 1) + a; i.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1); }
    }
    return { p, n, t, i };
  }
  // Profile [[radius, height], ...] turned around the Z axis
  function lathe(prof, seg = 40) {
    const at = v => { const x = Math.max(0, Math.min(1, v)) * (prof.length - 1), k = Math.min(prof.length - 2, Math.floor(x)), q = x - k; return [prof[k][0] + (prof[k + 1][0] - prof[k][0]) * q, prof[k][1] + (prof[k + 1][1] - prof[k][1]) * q]; };
    return surface(seg, (prof.length - 1) * 3, (u, v) => { const [r, z] = at(v), a = u * 2 * Math.PI; return [Math.cos(a) * r, Math.sin(a) * r, z]; });
  }
  // Separate flat triangles: [[a, b, c], ...]
  function facets(tris) {
    const p = [], n = [], i = [];
    for (const [a, b, c] of tris) {
      const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]);
      const m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...m) || 1;
      for (const q of [a, b, c]) { p.push(...q); n.push(...m.map(x => x / l)); i.push(i.length); }
    }
    return { p, n, i };
  }
  window.GL3D = { M, Q, create, surface, lathe, facets };
})();
