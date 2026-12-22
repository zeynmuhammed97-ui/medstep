/* Original MedStep companion: light-weight articulated motion of existing
   transparent artwork, not a video or an additional session timer. */
(() => {
  "use strict";
  const vertex = `
    attribute vec2 a_position;
    varying vec2 v_uv;
    void main() {
      gl_Position = vec4(a_position, 0.0, 1.0);
      v_uv = vec2((a_position.x + 1.0) * .5, (1.0 - a_position.y) * .5);
    }`;
  const fragment = `
    precision mediump float;
    varying vec2 v_uv;
    uniform sampler2D u_reading, u_writing;
    uniform float u_mix, u_blink;
    uniform vec4 u_head;
    uniform vec2 u_pen;
    const vec2 spriteSize = vec2(600.0, 800.0);

    // Smooth inverse displacement fields keep body parts connected. The
    // feet, lower body and outside of the book remain anchored in place.
    vec2 eye(vec2 p, vec2 center, float blink) {
      float a = abs(p.y - center.y);
      float xWeight = 1.0 - smoothstep(15.0, 40.0, abs(p.x - center.x));
      float shrink = 1.0 - .77 * blink;
      float radius = 60.0, halfEye = 22.0, edge = halfEye * shrink;
      if (a < radius && blink > .001) {
        float warped = a < edge ? a / shrink :
          halfEye + (a - edge) * (radius - halfEye) / (radius - edge);
        p.y = mix(p.y, center.y + sign(p.y - center.y) * warped, xWeight);
      }
      return p;
    }
    float bell(vec2 p, vec2 center, vec2 radius) {
      vec2 d = (p - center) / radius;
      return exp(-dot(d, d));
    }
    vec2 deform(vec2 uv, bool writing) {
      vec2 p = uv * spriteSize;
      vec2 neck = writing ? vec2(292.0, 304.0) : vec2(309.0, 304.0);
      float headWeight = 1.0 - smoothstep(284.0, 370.0, p.y);
      vec2 d = p - neck;
      float a = u_head.z;
      float c = cos(a), s = sin(a);
      vec2 rotated = vec2(c*d.x + s*d.y, -s*d.x + c*d.y);
      p = mix(p, neck + rotated - u_head.xy, headWeight);

      // Breath gently moves the upper chest, not the whole picture.
      p.y -= u_head.w * bell(p, vec2(300.0, 385.0), vec2(150.0, 86.0)) *
        smoothstep(290.0, 350.0, p.y) * (1.0 - smoothstep(435.0, 495.0, p.y));

      if (writing) {
        // Right wrist, fingers and pencil move together across the page.
        // Taper before the notebook's lower edge and along the forearm.
        float wrist = bell(p, vec2(218.0, 513.0), vec2(93.0, 80.0));
        wrist *= 1.0 - smoothstep(555.0, 589.0, p.y);
        p -= u_pen * wrist;
        p = eye(p, vec2(266.0, 258.0), u_blink);
        p = eye(p, vec2(342.0, 250.0), u_blink);
      } else {
        // Subtle shifts in the hands supporting the open textbook.
        float grip = bell(p, vec2(196.0, 526.0), vec2(46.0, 39.0)) +
          bell(p, vec2(437.0, 523.0), vec2(46.0, 39.0));
        p.y -= .35 * u_head.w * grip;
        p = eye(p, vec2(288.0, 252.0), u_blink);
        p = eye(p, vec2(367.0, 235.0), u_blink);
      }
      return p / spriteSize;
    }
    vec4 premul(vec4 color) { return vec4(color.rgb * color.a, color.a); }
    void main() {
      if (u_mix < .001) {
        gl_FragColor = premul(texture2D(u_reading, deform(v_uv, false)));
      } else if (u_mix > .999) {
        gl_FragColor = premul(texture2D(u_writing, deform(v_uv, true)));
      } else {
        vec4 r = premul(texture2D(u_reading, deform(v_uv, false)));
        vec4 w = premul(texture2D(u_writing, deform(v_uv, true)));
        gl_FragColor = mix(r, w, u_mix);
      }
    }`;

  const TAU = Math.PI * 2;
  const wave = (seconds, period, phase = 0) => Math.sin(TAU * seconds / period + phase);
  function gesture(seconds) {
    // A pen stroke comes in small groups with a natural pause between lines.
    // All movement is deterministic and reversible, with no new timer.
    const line = seconds % 4.8;
    const envelope = Math.min(1, line / .38, Math.max(0, (3.85 - line) / .55));
    const penX = envelope * (16 * wave(seconds, 1.18) + 7 * wave(seconds, .71, .8));
    const penY = envelope * (4.5 * wave(seconds, .87, 1.2)) - 6 * Math.max(0, Math.sin(Math.PI * Math.max(0, line - 3.85) / .95));
    const blinkTime = (seconds + 1.75) % 6.25;
    const blink = blinkTime < .26 ? Math.pow(Math.sin(Math.PI * blinkTime / .26), 1.5) : 0;
    return {
      head: [7.5 * wave(seconds, 5.6), 5 * wave(seconds, 4.3, .2),
        .039 * wave(seconds, 6.8, .6), 3.2 * wave(seconds, 4.8)],
      pen: [penX, penY], blink
    };
  }

  // Software fallback for devices where graphics acceleration is disabled.
  // Precompute masks once, then remap a small portrait at a reduced frame rate.
  function softwareRenderer(canvas, images) {
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) throw new Error("Canvas unavailable");
    const width = 240, height = 320, count = width * height;
    const layer = document.createElement("canvas");
    layer.width = width; layer.height = height;
    const lc = layer.getContext("2d", { willReadFrequently: true });
    const smooth = (a, b, n) => {
      const x = Math.max(0, Math.min(1, (n - a) / (b - a)));
      return x*x*(3-2*x);
    };
    const bell = (x,y,cx,cy,rx,ry) => Math.exp(-(((x-cx)/rx)**2 + ((y-cy)/ry)**2));
    const masks = images.map((img, index) => {
      lc.clearRect(0,0,width,height);
      lc.drawImage(img,0,0,width,height);
      const source = lc.getImageData(0,0,width,height).data;
      const head = new Float32Array(count), chest = new Float32Array(count), hand = new Float32Array(count);
      for (let y=0, i=0; y<height; y++) for(let x=0;x<width;x++,i++){
        const px=(x+.5)*2.5, py=(y+.5)*2.5;
        head[i]=1-smooth(284,370,py);
        chest[i]=bell(px,py,300,385,150,86)*smooth(290,350,py)*(1-smooth(435,495,py));
        hand[i]=index ? bell(px,py,218,513,93,80)*(1-smooth(555,589,py)) :
          .35*(bell(px,py,196,526,46,39)+bell(px,py,437,523,46,39));
      }
      return { source, head, chest, hand };
    });
    const output = lc.createImageData(width,height);
    function drawPose(index, motion, opacity) {
      const {source,head,chest,hand} = masks[index], out=output.data;
      const [dx,dy,angle,breath]=motion.head, cs=Math.cos(angle), sn=Math.sin(angle);
      const neckX=index?292:309, neckY=304, blink=motion.blink;
      const eyes=index?[[266,258],[342,250]]:[[288,252],[367,235]];
      for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i++){
        let px=(x+.5)*2.5, py=(y+.5)*2.5;
        const dX=px-neckX, dY=py-neckY, w=head[i];
        px += (cs*dX+sn*dY-dX-dx)*w;
        py += (-sn*dX+cs*dY-dY-dy)*w-breath*chest[i];
        if(index){px-=motion.pen[0]*hand[i];py-=motion.pen[1]*hand[i];}
        else py-=breath*hand[i];
        if(blink>.001 && py>185 && py<328) for(const [ex,ey] of eyes){
          const distance=Math.abs(py-ey), wx=Math.abs(px-ex);
          if(distance>=60||wx>=40)continue;
          const shrink=1-.77*blink, edge=22*shrink;
          const warped=distance<edge?distance/shrink:22+(distance-edge)*38/(60-edge);
          py+=(ey+Math.sign(py-ey)*warped-py)*(1-smooth(15,40,wx));
        }
        const sx=Math.max(0,Math.min(width-1,px/2.5-.5)), sy=Math.max(0,Math.min(height-1,py/2.5-.5));
        const xx=Math.floor(sx), yy=Math.floor(sy), fx=sx-xx, fy=sy-yy;
        const x2=Math.min(width-1,xx+1),y2=Math.min(height-1,yy+1);
        const a=(yy*width+xx)*4,b=(yy*width+x2)*4,c=(y2*width+xx)*4,d=(y2*width+x2)*4;
        const o=i*4;
        for(let k=0;k<4;k++)out[o+k]=(source[a+k]*(1-fx)+source[b+k]*fx)*(1-fy)+(source[c+k]*(1-fx)+source[d+k]*fx)*fy;
      }
      lc.putImageData(output,0,0);
      context.globalAlpha=opacity;
      context.drawImage(layer,0,0,canvas.width,canvas.height);
    }
    const draw = (seconds, blend) => {
      context.clearRect(0,0,canvas.width,canvas.height);
      const motion=gesture(seconds);
      if(blend<.999)drawPose(0,motion,1-blend);
      if(blend>.001)drawPose(1,motion,blend);
      context.globalAlpha=1;
    };
    draw.interval=75;
    return draw;
  }

  function makeRenderer(canvas, images) {
    const gl = canvas.getContext("webgl", {
      alpha: true, antialias: false, depth: false,
      stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: true,
      powerPreference: "low-power", failIfMajorPerformanceCaveat: false
    });
    if (!gl) return softwareRenderer(canvas, images);
    const shader = (type, source) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const message = gl.getShaderInfoLog(sh);
        gl.deleteShader(sh);
        throw new Error(message || "Could not compile companion motion");
      }
      return sh;
    };
    const program = gl.createProgram();
    const v = shader(gl.VERTEX_SHADER, vertex), f = shader(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, v);
    gl.attachShader(program, f);
    gl.linkProgram(program);
    gl.deleteShader(v);
    gl.deleteShader(f);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(message || "Could not link companion motion");
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const pos = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (let i = 0; i < images.length; i++) {
      const texture = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, images[i]);
      gl.uniform1i(gl.getUniformLocation(program, i ? "u_writing" : "u_reading"), i);
    }
    const mixUniform = gl.getUniformLocation(program, "u_mix");
    const blinkUniform = gl.getUniformLocation(program, "u_blink");
    const head = gl.getUniformLocation(program, "u_head");
    const pen = gl.getUniformLocation(program, "u_pen");
    return (seconds, blend) => {
      const motion = gesture(seconds);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform1f(mixUniform, blend);
      gl.uniform1f(blinkUniform, motion.blink);
      gl.uniform4fv(head, motion.head);
      gl.uniform2fv(pen, motion.pen);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
  }

  function setup() {
    const root = document.getElementById("focusView");
    const canvas = document.getElementById("focusCompanionMotion");
    if (!root || !canvas || typeof window.requestAnimationFrame !== "function") return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let renderer = null, preparing = null, failed = false, request = 0;
    let previousTime = null, simulated = 0, blend = 0, previousDraw = -Infinity;
    const visible = () => root.classList.contains("active") &&
      root.dataset.optionsOpen !== "true" && !document.hidden;
    const canAnimate = () => visible() && root.dataset.sceneLayout !== "integrated" && root.dataset.phase === "focus" &&
      root.dataset.motion === "true" && !preference.matches &&
      ["reading", "writing"].includes(root.dataset.pose);
    const running = () => canAnimate() && root.dataset.status === "running";

    function stop(hide) {
      if (request) window.cancelAnimationFrame(request);
      request = 0;
      previousTime = null;
      previousDraw = -Infinity;
      if (hide) root.removeAttribute("data-companion-animated");
    }
    function fit() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      // Respect the portrait sprite ratio and bound rendering cost on phones.
      const height = Math.round(Math.min(800, rect.height * Math.min(window.devicePixelRatio || 1, 1.5),
        rect.width * (4 / 3) * Math.min(window.devicePixelRatio || 1, 1.5)));
      const width = Math.max(1, Math.round(height * .75));
      if (height > 0 && (canvas.width !== width || canvas.height !== height)) {
        canvas.width = width;
        canvas.height = height;
      }
    }
    function frame(time) {
      request = 0;
      if (!running() || !renderer) { stop(!canAnimate()); return; }
      if (previousTime === null) previousTime = time;
      const step = Math.min(.10, Math.max(0, (time - previousTime) / 1000));
      previousTime = time;
      simulated += step;
      const target = root.dataset.pose === "writing" ? 1 : 0;
      // Crossfade gently between the two original poses.
      const change = Math.min(1, step / .65);
      blend = target > blend ? Math.min(target, blend + change) : Math.max(target, blend - change);
      if (time - previousDraw >= (renderer.interval || 38)) {
        try {
          renderer(simulated, blend);
          if (root.dataset.companionAnimated !== "true") root.dataset.companionAnimated = "true";
          previousDraw = time;
        } catch (_) {
          failed = true;
          stop(true);
          return;
        }
      }
      request = window.requestAnimationFrame(frame);
    }

    function loadImage(path) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = path;
      });
    }
    async function prepare() {
      if (preparing || renderer || failed) return;
      preparing = Promise.all([
        loadImage("/assets/focus-scenes/nuwa-reading.webp"),
        loadImage("/assets/focus-scenes/nuwa-writing.webp")
      ]).then(images => {
        fit();
        renderer = makeRenderer(canvas, images);
        blend = root.dataset.pose === "writing" ? 1 : 0;
      }).catch(() => { failed = true; stop(true); }).finally(() => {
        preparing = null;
        reconcile();
      });
    }
    function reconcile() {
      if (!running()) {
        // Keep the last rendered pose on pause; hide it on break, home,
        // settings, reduced motion or completion. No hidden drawing work.
        stop(!canAnimate() || root.dataset.status !== "paused");
        if (root.dataset.status === "idle" || root.dataset.status === "completed") simulated = 0;
        return;
      }
      if (failed) return;
      if (!renderer) { void prepare(); return; }
      fit();
      if (!request) request = window.requestAnimationFrame(frame);
    }

    canvas.addEventListener("webglcontextlost", event => {
      event.preventDefault();
      renderer = null;
      failed = true;
      stop(true); // CSS pose fallback is always present.
    });
    canvas.addEventListener("webglcontextrestored", () => {
      renderer = null;
      failed = false;
      reconcile();
    });
    new MutationObserver(reconcile).observe(root, {
      attributes: true,
      attributeFilter: ["class", "data-status", "data-phase", "data-pose", "data-motion", "data-options-open", "data-scene-layout"]
    });
    document.addEventListener("visibilitychange", reconcile);
    preference.addEventListener?.("change", reconcile);
    window.addEventListener("resize", () => {
      if (!renderer || !canAnimate()) return;
      fit();
      // Resizing clears the canvas, so repaint the frozen frame once.
      if (root.dataset.status === "paused" && root.dataset.companionAnimated === "true") renderer(simulated, blend);
      else reconcile();
    }, { passive: true });
    reconcile();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup, { once: true });
  else setup();
})();
