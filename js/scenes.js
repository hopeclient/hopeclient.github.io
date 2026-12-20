const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b);
const ease = (t) => t * t * (3 - 2 * t);

// ---------- WebGL ----------

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Рисует один шейдер на весь холст.
class Painter {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!this.gl) throw new Error("WebGL2 недоступен");
    this.programs = new Map();
  }

  use(name) {
    const { gl } = this;
    if (!this.programs.has(name)) {
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, SHADERS[name]]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(shader)}`);
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(program)}`);
      this.programs.set(name, { program, at: new Map() });
    }
    this.current = this.programs.get(name);
    gl.useProgram(this.current.program);
  }

  set(name, ...v) {
    const { gl, current } = this;
    if (!current.at.has(name)) current.at.set(name, gl.getUniformLocation(current.program, name));
    const at = current.at.get(name);
    if (v.length === 1) gl.uniform1f(at, v[0]);
    else gl.uniform2f(at, v[0], v[1]);
  }

  // Форма крыльев: поле расстояний логотипа.
  loadShape() {
    const { gl } = this;
    const data = new Uint16Array(Uint8Array.from(atob(WINGS_SHAPE), (c) => c.charCodeAt(0)).buffer);
    const width = 384;
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, width, data.length / width, 0, gl.RED, gl.HALF_FLOAT, data);
    for (const [k, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
}

// Живая сцена на странице: рисуется, только пока видна.
class Scene extends Painter {
  // budget — сколько пикселей рисовать самое большее: бережёт слабые видеокарты.
  constructor(canvas, budget) {
    super(canvas);
    this.budget = budget;
    this.visible = false;
    this.start = performance.now() - 40000;
    new IntersectionObserver(([e]) => {
      const was = this.visible;
      this.visible = e.isIntersecting;
      if (this.visible && !was) this.loop();
    }).observe(canvas);
    new ResizeObserver(() => {
      this.resize();
      if (still) this.frame();
    }).observe(canvas);
    this.resize();
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(this.budget / Math.max(w * h, 1)));
    this.ratio = ratio;
    this.canvas.width = Math.max(1, Math.round(w * ratio));
    this.canvas.height = Math.max(1, Math.round(h * ratio));
  }

  draw() {
    const { gl, canvas } = this;
    gl.viewport(0, 0, canvas.width, canvas.height);
    this.set("uRes", canvas.width, canvas.height);
    this.set("u_Time", still ? 46 : (performance.now() - this.start) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  loop() {
    if (!this.visible) return;
    this.pace();
    this.frame();
    if (!still) requestAnimationFrame(() => this.loop());
  }

  // Если кадры идут медленно, рисуем в меньшем разрешении.
  pace() {
    const now = performance.now();
    const step = now - (this.last || now);
    this.last = now;
    if (step <= 0 || step > 200) return;
    this.slow = (this.slow || 16) * 0.95 + step * 0.05;
    this.count = (this.count || 0) + 1;
    if (this.count > 60 && this.slow > 22 && this.budget > 3e5) {
      this.budget *= 0.72;
      this.count = 0;
      this.slow = 16;
      this.resize();
    }
  }
}

// ---------- Крылья в луче света ----------

class Wings extends Scene {
  // finish — последний блок главной, куда крылья возвращаются.
  constructor(canvas, finish) {
    super(canvas, 1.15e6);
    this.use("wings");
    this.loadShape();
    this.finish = finish;
    this.scroll = scrollY;
    this.born = performance.now();
    this.home = true;   // на других страницах остаётся только пыль
    this.here = 1;
    if (still) addEventListener("scroll", () => this.frame(), { passive: true });
  }

  frame() {
    if (!this.born) return;
    const now = performance.now();
    const age = still ? 9 : (now - this.born) / 1000;
    const t = still ? 2.2 : now / 1000;
    const passed = Math.min(now - (this.before || now), 100);
    this.before = now;
    const gap = scrollY - this.scroll;
    if (still || Math.abs(gap) > innerHeight * 1.5) this.scroll = scrollY;
    else this.scroll += gap * (1 - Math.exp(-passed / 110));
    const goal = this.home ? 1 : 0;
    this.here = still ? goal : clamp(this.here + Math.sign(goal - this.here) * passed / 450);
    const here = ease(this.here);

    const { clientWidth: w, clientHeight: h } = this.canvas;
    const aspect = w / h;
    const phone = w <= 820;
    const gone = this.scroll / h;
    const { finish } = this;
    const back = this.home ? (finish.offsetTop + finish.offsetHeight - h - this.scroll) / h : 9;  // 0 — конец главной
    const last = back < 1.3;

    let x = 0, y, size, show, beam;
    if (last) {
      size = phone ? aspect * 1.75 : Math.min(1.02, aspect * 1.2);
      y = (phone ? 0.30 : 0.27) - back * 1.5;
      show = 1;
      beam = ease(clamp(1.25 - back));
    } else {
      size = phone ? aspect * 1.72 : Math.min(1.16, aspect * 0.72);
      x = phone ? 0 : Math.min(aspect * 0.40, 1000 / h);
      y = (phone ? 0.36 : 0.20) + gone * 1.7;
      show = gone < 1.2 ? 1 : 0;
      beam = ease(clamp(1.35 - gone * 1.25));
    }
    const intro = ease(clamp(age / 1.8));
    this.set("uPos", x, y);
    this.set("uSize", size * (0.55 + 0.45 * here));
    this.set("uTurn", Math.sin(t * 0.36) * 0.62 + (last ? back * 0.9 : gone * 1.1) + (1 - here) * 1.2, Math.sin(t * 0.27) * 0.16 - 0.04);
    this.set("uBeam", beam * intro * here * (phone ? 0.62 : 1));
    this.set("uShow", show * here * clamp(age / 0.5));
    this.set("uDust", 0.55 * intro);
    this.draw();
  }
}

// ---------- Небо ----------

const VIEWS = { night: [-0.50, 0.20], morning: [0.66, 0.12], aqua: [0.50, 0.24] };

class Sky extends Scene {
  constructor(canvas) {
    super(canvas, 0.8e6);
    this.mode = "night";
    this.look = [...VIEWS.night];
    this.goal = [...this.look];
    this.drag();
  }

  drag() {
    const { canvas } = this;
    let last = null;
    const turn = (dx, dy) => {
      this.goal[0] += dx;
      this.goal[1] = clamp(this.goal[1] + dy, 0.05, 1.2);
      this.held = true;
      if (still) this.frame();
    };
    canvas.addEventListener("pointerdown", (e) => {
      last = [e.clientX, e.clientY];
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!last) return;
      const k = 1.4 / canvas.clientHeight;
      turn((last[0] - e.clientX) * k, e.pointerType === "touch" ? 0 : (e.clientY - last[1]) * k);
      last = [e.clientX, e.clientY];
    });
    for (const name of ["pointerup", "pointercancel"]) canvas.addEventListener(name, () => (last = null));
    canvas.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }[e.key];
      if (!step) return;
      e.preventDefault();
      turn(...step);
    });
  }

  choose(mode) {
    if (mode === this.mode) return;
    this.canvas.classList.add("switching");
    setTimeout(() => {
      this.mode = mode;
      this.goal = [...VIEWS[mode]];
      this.look = [this.goal[0] - 0.25, this.goal[1]];
      this.held = false;
      this.frame();
      this.canvas.classList.remove("switching");
    }, still ? 0 : 330);
  }

  frame() {
    if (!this.held && !still) this.goal[0] += 0.00012;  // еле заметный поворот, пока никто не трогает
    for (const i of [0, 1]) this.look[i] += (this.goal[i] - this.look[i]) * (still ? 1 : 0.09);
    this.use(this.mode);
    this.set("uLook", this.look[0], this.look[1]);
    this.draw();
  }
}
