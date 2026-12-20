// Шейдеры сайта. Небо перенесено из клиента (модуль Atmosphere).

const SHADERS = {};

SHADERS.night = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float u_Time;
out vec4 OutColor;
float saturate(float v) { return clamp(v, 0.0, 1.0); }

// ── Шум ─────────────────────────────────────────────────────────────────────

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
        sum += valueNoise(p) * amp;
        p = p * 2.03 + vec2(17.1, 9.7);
        amp *= 0.5;
    }
    return sum;
}
uniform vec2 uLook;

vec3 viewDir() {
    vec2 p = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y * 0.70;
    vec3 d = normalize(vec3(p, 1.0));
    float c = cos(uLook.y), s = sin(uLook.y);
    d = vec3(d.x, d.y * c + d.z * s, d.z * c - d.y * s);
    c = cos(uLook.x); s = sin(uLook.x);
    return vec3(d.x * c + d.z * s, d.y, d.z * c - d.x * s);
}

// Горизонт из блоков: дальний хребет в дымке и чёрный ближний.
float ridge(vec3 d, float columns, float seed, float base, float amp) {
    float a = atan(d.x, d.z) / 6.28318530718;
    float q = (floor(a * columns) + 0.5) / columns * 6.28318530718;
    float h = fbm(vec2(sin(q), cos(q)) * 4.0 + seed);
    h = floor((h - 0.5) * 22.0) / 22.0 * amp + base;
    return step(d.y / length(d.xz), h);
}

void finish(vec3 col, vec3 haze, vec3 d) {
    col = mix(col, haze, ridge(d, 420.0, 3.0, 0.030, 0.34));
    col = mix(col, vec3(0.0), ridge(d, 260.0, 11.0, -0.035, 0.30));
    col += (hash12(gl_FragCoord.xy + fract(u_Time) * 91.0) - 0.5) * 0.012;
    OutColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}

const vec3 u_MoonTint = vec3(0.44, 0.55, 1.0);
const float u_MoonSize = 1.35;
const float u_MilkyWay = 1.5;
const float u_Stars = 1.25;
const float u_ShootingStars = 1.0;

// ── Небо ────────────────────────────────────────────────────────────────────

// Стереографическая проекция от нижнего полюса: равномерная сетка над горизонтом.
vec2 skyUv(vec3 d) {
    return d.xz / (1.0 + max(d.y, -0.95));
}

vec3 skyGradient(vec3 d, vec3 moonDir) {
    float h = saturate(d.y);
    vec3 zenith = vec3(0.006, 0.010, 0.032);
    vec3 mid = vec3(0.020, 0.032, 0.085);
    vec3 horizon = vec3(0.070, 0.075, 0.170);
    vec3 col = mix(horizon, mid, smoothstep(0.0, 0.25, h));
    col = mix(col, zenith, smoothstep(0.2, 0.9, h));
    // Ниже горизонта — тёмная «земная тень».
    col = mix(col, vec3(0.010, 0.012, 0.030), smoothstep(0.0, -0.25, d.y));
    // Тёплое свечение у горизонта, как от далёкого города.
    col += vec3(0.060, 0.030, 0.050) * exp(-abs(d.y) * 14.0);
    // Небо светлее со стороны луны.
    float toMoon = saturate(dot(d, moonDir));
    col += u_MoonTint * 0.06 * pow(toMoon, 3.0);
    return col;
}

vec3 starLayer(vec2 uv, float scale, float density, float seed, float boost) {
    vec2 p = uv * scale;
    // Производные считаем до ветвления — иначе fwidth не определён.
    float px = max(fwidth(p.x), fwidth(p.y));
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5;
    float h = hash12(id + seed);
    if (h < 1.0 - density * boost) return vec3(0.0);

    vec2 offset = (hash22(id + seed * 1.37) - 0.5) * 0.7;
    float dist = length(f - offset);
    // Размер звезды не меньше пикселя — без мерцающей «пыли» от алиасинга.
    float radius = max(px * 0.9, 0.035 + 0.07 * hash12(id + seed + 4.2));
    float core = exp(-dist * dist / (radius * radius));
    float glow = exp(-dist / (radius * 3.5)) * 0.25;

    float twinkle = 0.65 + 0.35 * sin(u_Time * (1.5 + h * 5.0) + h * 60.0);
    float temp = hash12(id + seed + 9.1);
    vec3 tint = temp < 0.33 ? vec3(0.75, 0.85, 1.0) : (temp < 0.85 ? vec3(1.0) : vec3(1.0, 0.86, 0.70));
    float brightness = 0.6 + 1.4 * pow(hash12(id + seed + 2.7), 3.0);
    return tint * (core + glow) * twinkle * brightness;
}

vec3 milkyWay(vec3 d, vec2 uv, out float band) {
    vec3 axis = normalize(vec3(0.35, 0.45, -0.82));
    float dist = dot(d, axis);
    band = exp(-dist * dist * 14.0) * smoothstep(-0.05, 0.25, d.y);
    if (band < 0.002) return vec3(0.0);

    float clouds = fbm(uv * 2.6 + vec2(3.1, 7.7));
    float detail = fbm(uv * 6.5 + vec2(11.0, 2.0));
    float dust = smoothstep(0.42, 0.72, fbm(uv * 4.2 + vec2(5.3, 1.9)));
    float intensity = band * (0.35 + clouds * 0.9) * (0.6 + detail * 0.6) * (1.0 - dust * 0.75);

    vec3 core = vec3(0.55, 0.50, 0.75);
    vec3 edge = vec3(0.25, 0.32, 0.65);
    return mix(edge, core, smoothstep(0.3, 0.9, band)) * intensity * 0.32;
}

vec3 moon(vec3 d, vec3 moonDir, out float moonMask) {
    float radius = 0.038 * u_MoonSize;
    float c = clamp(dot(d, moonDir), -1.0, 1.0);
    float angle = acos(c);

    // Ореол: широкий мягкий и плотный у края.
    vec3 halo = u_MoonTint * (exp(-angle * angle / (radius * radius * 30.0)) * 0.22
            + exp(-angle / (radius * 1.6)) * 0.35);

    float aa = max(fwidth(angle), 0.0005);
    moonMask = 1.0 - smoothstep(radius - aa, radius + aa, angle);
    if (moonMask <= 0.0) return halo;

    // Локальные координаты на диске луны.
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
    vec3 up = cross(moonDir, right);
    vec3 rel = d - moonDir * c;
    vec2 q = vec2(dot(rel, right), dot(rel, up)) / sin(radius);
    float r2 = saturate(dot(q, q));
    float limb = sqrt(1.0 - r2);

    float maria = smoothstep(0.45, 0.75, fbm(q * 2.2 + vec2(4.0, 1.0)));
    float craters = fbm(q * 7.0 + vec2(1.3, 8.1));
    float surface = 1.0 - maria * 0.28 - (craters - 0.5) * 0.18;

    vec3 base = mix(vec3(0.80, 0.84, 0.92), vec3(1.0, 0.99, 0.96), limb);
    return halo + base * surface * (0.55 + 0.45 * limb) * 1.25;
}

vec3 shootingStar(vec2 uv) {
    float px = max(fwidth(uv.x), fwidth(uv.y));
    if (u_ShootingStars <= 0.0) return vec3(0.0);
    float period = 7.0;
    float t = u_Time / period;
    float index = floor(t);
    float phase = fract(t);
    float duration = 0.11;
    if (phase > duration) return vec3(0.0);
    float progress = phase / duration;

    vec2 rnd = hash22(vec2(index, 3.7));
    if (rnd.x < 0.35) return vec3(0.0); // не каждый цикл — так реже и неожиданнее
    vec2 start = (hash22(vec2(index, 9.1)) - 0.5) * 1.1;
    float a = rnd.y * 6.2831853;
    vec2 dir = vec2(cos(a), sin(a));
    float streakLen = 0.35;

    vec2 head = start + dir * progress * 0.9;
    vec2 tail = head - dir * streakLen * (0.4 + 0.6 * progress);
    vec2 pa = uv - tail;
    vec2 ba = head - tail;
    float h = saturate(dot(pa, ba) / dot(ba, ba));
    float dist = length(pa - ba * h);

    float width = max(px * 1.2, 0.0025);
    float streak = exp(-dist * dist / (width * width)) * h * h;
    float fade = sin(progress * 3.14159265);
    return vec3(0.85, 0.92, 1.0) * streak * fade * 1.6;
}

vec3 nightSky(vec3 d, vec3 moonDir) {
    vec3 col = skyGradient(d, moonDir);
    vec2 uv = skyUv(d);
    float above = smoothstep(-0.02, 0.12, d.y);

    float band = 0.0;
    vec3 mw = milkyWay(d, uv, band) * u_MilkyWay;
    col += mw;

    float moonMask = 0.0;
    vec3 moonCol = moon(d, moonDir, moonMask);

    // Звёзды гаснут у горизонта и возле луны, гуще в Млечном пути.
    float moonGlare = 1.0 - saturate(exp(-acos(clamp(dot(d, moonDir), -1.0, 1.0)) / (0.038 * u_MoonSize * 4.0)));
    float boost = 1.0 + band * u_MilkyWay * 2.5;
    vec3 stars = starLayer(uv, 90.0, 0.045, 1.0, boost) * 1.0
            + starLayer(uv, 190.0, 0.060, 7.0, boost) * 0.65
            + starLayer(uv, 360.0, 0.070, 13.0, boost) * 0.38;
    col += stars * u_Stars * above * moonGlare * (1.0 - moonMask);

    col += shootingStar(uv) * above;
    col = mix(col, moonCol, moonMask) + moonCol * (1.0 - moonMask);
    return col;
}

void main() {
    vec3 d = viewDir();
    vec3 col = nightSky(d, normalize(vec3(-0.55, 0.42, 0.72)));
    // Тёмное небо чуть светлее, яркая луна — без пересвета.
    float peak = max(col.r, max(col.g, col.b));
    col *= mix(1.35, 0.66, smoothstep(0.45, 1.0, peak));
    finish(col, vec3(0.030, 0.034, 0.080), d);
}
`;

SHADERS.morning = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float u_Time;
out vec4 OutColor;
float saturate(float v) { return clamp(v, 0.0, 1.0); }

// ── Шум ─────────────────────────────────────────────────────────────────────

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
        sum += valueNoise(p) * amp;
        p = p * 2.03 + vec2(17.1, 9.7);
        amp *= 0.5;
    }
    return sum;
}
uniform vec2 uLook;

vec3 viewDir() {
    vec2 p = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y * 0.70;
    vec3 d = normalize(vec3(p, 1.0));
    float c = cos(uLook.y), s = sin(uLook.y);
    d = vec3(d.x, d.y * c + d.z * s, d.z * c - d.y * s);
    c = cos(uLook.x); s = sin(uLook.x);
    return vec3(d.x * c + d.z * s, d.y, d.z * c - d.x * s);
}

// Горизонт из блоков: дальний хребет в дымке и чёрный ближний.
float ridge(vec3 d, float columns, float seed, float base, float amp) {
    float a = atan(d.x, d.z) / 6.28318530718;
    float q = (floor(a * columns) + 0.5) / columns * 6.28318530718;
    float h = fbm(vec2(sin(q), cos(q)) * 4.0 + seed);
    h = floor((h - 0.5) * 22.0) / 22.0 * amp + base;
    return step(d.y / length(d.xz), h);
}

void finish(vec3 col, vec3 haze, vec3 d) {
    col = mix(col, haze, ridge(d, 420.0, 3.0, 0.030, 0.34));
    col = mix(col, vec3(0.0), ridge(d, 260.0, 11.0, -0.035, 0.30));
    col += (hash12(gl_FragCoord.xy + fract(u_Time) * 91.0) - 0.5) * 0.012;
    OutColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}

const vec3 u_SunColor = vec3(1.0, 0.77, 0.54);

// Рассветное небо: персиковый горизонт к солнцу, бледно-голубой зенит, тонкие перистые облака.
vec3 dawnSky(vec3 d, vec3 sun) {
    float h = saturate(d.y);
    float mu = dot(d, sun);
    float sunSide = pow(saturate(mu * 0.5 + 0.5), 3.0);

    vec3 zenith = vec3(0.40, 0.54, 0.76);
    vec3 mid = vec3(0.68, 0.74, 0.86);
    vec3 horizon = mix(vec3(0.82, 0.80, 0.84), mix(vec3(1.0, 0.78, 0.66), u_SunColor, 0.45), sunSide);
    vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
    col = mix(col, zenith, smoothstep(0.18, 0.85, h));
    col = mix(col, horizon * 0.85, smoothstep(0.0, -0.2, d.y));

    // Свечение вокруг солнца и вдоль горизонта к нему.
    float m = saturate(mu);
    col += u_SunColor * (pow(m, 6.0) * 0.40 + pow(m, 48.0) * 0.55);
    col += u_SunColor * 0.30 * exp(-abs(d.y) * 7.0) * sunSide;

    // Солнечный диск.
    float disc = smoothstep(0.99935, 0.99970, mu);
    col += vec3(1.0, 0.95, 0.85) * disc * 1.6;

    // Перистые облака, подсвеченные снизу тёплым светом.
    if (d.y > 0.0) {
        vec2 uv = d.xz / (d.y + 0.18);
        float streaks = fbm(uv * vec2(0.9, 3.2) + vec2(u_Time * 0.004, 0.0));
        float cirrus = smoothstep(0.50, 0.78, streaks) * smoothstep(0.0, 0.15, d.y);
        vec3 cloudCol = mix(vec3(0.92, 0.88, 0.92), u_SunColor * 1.15, sunSide * 0.8);
        col = mix(col, cloudCol, cirrus * 0.55);
    }
    return col;
}

void main() {
    vec3 d = viewDir();
    vec3 sun = normalize(vec3(0.82, 0.20, 0.55));
    vec3 col = dawnSky(d, sun);
    float mu = clamp(dot(d, sun), 0.0, 1.0);
    vec3 fog = mix(vec3(0.60, 0.65, 0.76), u_SunColor, pow(mu, 4.0) * 0.75);
    col = mix(col, fog, exp(-max(d.y, 0.0) * 16.0) * (0.55 + 0.35 * fbm(d.xz * 5.0 + u_Time * 0.03)));
    col = 1.0 - exp(-col * col * 1.25);
    finish(col, fog * vec3(0.30, 0.28, 0.32), d);
}
`;

SHADERS.aqua = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float u_Time;
out vec4 OutColor;
float saturate(float v) { return clamp(v, 0.0, 1.0); }

// ── Шум ─────────────────────────────────────────────────────────────────────

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}

float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
    float sum = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
        sum += valueNoise(p) * amp;
        p = p * 2.03 + vec2(17.1, 9.7);
        amp *= 0.5;
    }
    return sum;
}
uniform vec2 uLook;

vec3 viewDir() {
    vec2 p = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y * 0.70;
    vec3 d = normalize(vec3(p, 1.0));
    float c = cos(uLook.y), s = sin(uLook.y);
    d = vec3(d.x, d.y * c + d.z * s, d.z * c - d.y * s);
    c = cos(uLook.x); s = sin(uLook.x);
    return vec3(d.x * c + d.z * s, d.y, d.z * c - d.x * s);
}

// Горизонт из блоков: дальний хребет в дымке и чёрный ближний.
float ridge(vec3 d, float columns, float seed, float base, float amp) {
    float a = atan(d.x, d.z) / 6.28318530718;
    float q = (floor(a * columns) + 0.5) / columns * 6.28318530718;
    float h = fbm(vec2(sin(q), cos(q)) * 4.0 + seed);
    h = floor((h - 0.5) * 22.0) / 22.0 * amp + base;
    return step(d.y / length(d.xz), h);
}

void finish(vec3 col, vec3 haze, vec3 d) {
    col = mix(col, haze, ridge(d, 420.0, 3.0, 0.030, 0.34));
    col = mix(col, vec3(0.0), ridge(d, 260.0, 11.0, -0.035, 0.30));
    col += (hash12(gl_FragCoord.xy + fract(u_Time) * 91.0) - 0.5) * 0.012;
    OutColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
float caustic(vec2 uv, float time) {
    vec2 p = mod(uv * 6.28318530718, 6.28318530718) - 250.0;
    vec2 i = vec2(p);
    float c = 1.0;
    float inten = 0.005;
    for (int n = 0; n < 4; n++) {
        float tt = time * (1.0 - (3.5 / float(n + 1)));
        i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
        c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
    }
    c /= 4.0;
    c = 1.17 - pow(c, 1.4);
    return pow(abs(c), 7.0);
}

void main() {
    vec3 d = viewDir();
    vec3 tint = vec3(0.078, 0.612, 0.722);
    vec3 sun = normalize(vec3(0.50, 0.62, 0.36));
    float up = smoothstep(-0.35, 0.85, d.y);
    vec3 col = mix(tint * 0.42, tint * 1.25 + vec3(0.18, 0.22, 0.20), up);
    float amt = max(dot(d, sun), 0.0);
    col += vec3(1.0, 0.98, 0.90) * (pow(amt, 700.0) * 3.0 + pow(amt, 24.0) * 0.55);
    float rays = pow(0.5 + 0.5 * sin(atan(d.x, d.z) * 18.0 - u_Time * 1.2), 3.0) * pow(amt, 3.0) * smoothstep(0.02, 0.45, d.y);
    col += vec3(0.75, 0.95, 1.0) * rays * 0.5;
    vec2 uv = d.xz / max(0.25, d.y + 0.45);
    col += vec3(0.9, 1.0, 1.0) * caustic(uv * 0.35, u_Time * 0.35) * 0.35 * up;
    col = 1.0 - exp(-col * 0.85);
    finish(col, tint * 0.24, d);
}
`;

// Металлические крылья в луче света. Форма — поле расстояний логотипа (assets/wings.bin),
// выдавленное в объём; тень от крыльев в луче считается по-настоящему.
SHADERS.wings = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float u_Time;
uniform sampler2D uSdf;
uniform vec2 uPos;     // центр крыльев, в половинах высоты экрана
uniform float uSize;   // ширина крыльев в тех же единицах
uniform vec2 uTurn;    // поворот вокруг вертикали и горизонтали
uniform float uBeam;   // яркость луча
uniform float uShow;   // видимость крыльев
uniform float uDust;   // пыль без луча
out vec4 OutColor;

const vec2 kDomain = vec2(1.20000, 0.83971);  // размер поля в ширинах логотипа
const float kEye = 5.0;

float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float flat2(vec2 q) {
    vec2 uv = vec2(q.x, -q.y) / kDomain + 0.5;
    vec2 over = max(abs(q) - kDomain * 0.5, 0.0);
    return texture(uSdf, clamp(uv, 0.0, 1.0)).r + length(over);
}
// Грани сходятся к середине крыла, как заточка у клинка.
float solid(vec3 q) {
    float d = flat2(q.xy);
    float half_ = 0.012 + 0.62 * min(max(-d, 0.0), 0.075);
    return max(d, (abs(q.z) - half_) * 0.84);
}

mat3 turn(vec2 a) {
    float c = cos(a.x), s = sin(a.x), k = cos(a.y), m = sin(a.y);
    return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c) * mat3(1.0, 0.0, 0.0, 0.0, k, m, 0.0, -m, k);
}

// Студийный свет: большая мягкая панель сверху и узкие полосы для бликов.
float studio(vec3 r) {
    float e = 0.085 + 0.13 * smoothstep(-0.6, 1.0, r.y);
    e += 1.15 * smoothstep(0.25, 0.95, dot(r, normalize(vec3(0.55, 0.75, 0.45))));
    e += 0.85 * smoothstep(0.10, 0.0, abs(r.x * 0.85 + r.y * 0.35 - 0.18)) * smoothstep(-0.3, 0.5, r.z);
    e += 0.40 * smoothstep(0.07, 0.0, abs(r.x * 0.7 - r.y * 0.5 + 0.52));
    e += 0.30 * pow(max(dot(r, normalize(vec3(-0.9, -0.1, 0.3))), 0.0), 5.0);
    return e;
}

vec3 gSource, gAxis;

// Сколько света доходит до точки от источника: конус со «шторами».
float beam(vec3 x) {
    vec3 v = x - gSource;
    float along = max(dot(v, gAxis), 0.01);
    vec3 side = (v - gAxis * along) / along;
    float r = length(side) / 0.25;
    if (r > 1.0) return 0.0;
    vec3 e1 = normalize(cross(gAxis, vec3(0.0, 0.0, 1.0)));
    vec2 q = vec2(dot(side, e1), dot(side, cross(gAxis, e1)));
    float t = u_Time * 0.05;
    float rays = noise(q * 30.0 + t) * 0.68 + noise(q * 62.0 - t * 1.7) * 0.32;
    rays = 0.18 + 1.5 * smoothstep(0.34, 0.80, rays);
    return pow(1.0 - r, 1.5) * rays / (0.55 + 0.16 * along * along);
}

void main() {
    vec2 p = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;
    float pixel = 2.0 / uRes.y;
    vec3 ro = vec3(0.0, 0.0, kEye), rd = normalize(vec3(p, -kEye));
    vec3 center = vec3(uPos, 0.0);
    mat3 rot = turn(uTurn);
    gSource = center + vec3(0.95, 2.75, 0.75);
    gAxis = normalize(center - gSource);

    // ---- Луч света с тенью от крыльев ----
    float fog = 0.0;
    float dust = max(uBeam, uDust);
    if (uBeam > 0.001) {
        vec3 normal = rot * vec3(0.0, 0.0, 1.0);
        float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (int i = 0; i < 13; i++) {
            float z = 0.35 - 0.7 * (float(i) + jitter) / 13.0;
            vec3 x = ro + rd * ((z - ro.z) / rd.z);
            float l = beam(x);
            if (l < 0.002) continue;
            vec3 to = gSource - x;
            float k = dot(center - x, normal) / dot(to, normal);
            if (k > 0.0 && k < 1.0 && uShow > 0.0) {
                vec3 hit = (x + to * k - center) * rot / uSize;
                l *= mix(1.0, smoothstep(-0.006, 0.012, flat2(hit.xy)), uShow);
            }
            fog += l;
        }
        fog = fog / 13.0 * uBeam;
        fog *= 0.72 + 0.56 * noise(p * 2.2 + vec2(u_Time * 0.04, -u_Time * 0.06));

    }
    if (dust > 0.001) {
        // Пыль: видна только там, где светло.
        float here = beam(vec3(p, 0.0)) * dust;
        for (int i = 0; i < 3; i++) {
            float s = 9.0 + float(i) * 7.0;
            vec2 g = p * s + vec2(sin(u_Time * 0.11 + float(i)) * 0.6, u_Time * (0.10 + 0.05 * float(i)));
            vec2 id = floor(g);
            float h = hash(id + float(i) * 17.0);
            if (h < 0.72) continue;
            vec2 at = 0.5 + 0.35 * vec2(sin(u_Time * 0.6 + h * 50.0), cos(u_Time * 0.5 + h * 90.0));
            float r = length(fract(g) - at) / s;
            fog += here * smoothstep(pixel * 1.9, pixel * 0.3, r) * (0.5 + 0.5 * sin(u_Time * 1.3 + h * 80.0)) * 1.1;
        }
    }
    float col = 0.0196 + fog * 1.45;

    // ---- Крылья ----
    if (uShow > 0.001) {
        vec3 o = (ro - center) * rot / uSize, d = rd * rot;  // умножение слева — обратный поворот
        vec3 box = vec3(0.52, 0.32, 0.065), inv = 1.0 / d;
        vec3 a = (-box - o) * inv, b = (box - o) * inv;
        vec3 lo = min(a, b), hi = max(a, b);
        float t = max(max(lo.x, lo.y), lo.z), far = min(min(hi.x, hi.y), hi.z);
        if (t < far) {
            float near = 1.0, at = t;
            float eps = pixel / uSize;
            for (int i = 0; i < 56 && t < far; i++) {
                float s = solid(o + d * t);
                if (s < near) { near = s; at = t; }
                if (s < eps * 0.25) break;
                t += max(s * 0.72, eps * 0.4);
            }
            float cover = smoothstep(eps, eps * 0.25, near) * uShow;
            if (cover > 0.0) {
                vec3 q = o + d * at;
                vec2 e = vec2(0.0022, 0.0);
                vec3 n = normalize(vec3(solid(q + e.xyy) - solid(q - e.xyy), solid(q + e.yxy) - solid(q - e.yxy),
                                        solid(q + e.yyx) - solid(q - e.yyx)));
                // Шлифовка: едва заметная рябь на металле.
                n.xy += (noise(q.xy * vec2(260.0, 40.0)) - 0.5) * 0.020;
                vec3 world = rot * normalize(n);
                vec3 x = ro + rd * (at * uSize);
                vec3 r = reflect(rd, world);
                vec3 l = normalize(gSource - x);
                float lit = beam(x) * uBeam;
                float fres = pow(1.0 - max(dot(-rd, world), 0.0), 4.0);
                float metal = studio(r) * (0.40 + 0.60 * uBeam);
                metal += max(dot(world, l), 0.0) * lit * 0.75;
                metal += pow(max(dot(r, l), 0.0), 26.0) * lit * 2.2;
                metal += fres * 0.35;
                col = mix(col, metal * 1.18 + fog * 0.40, cover);
            }
        }
    }

    col = 1.0 - exp(-col * 1.25);
    col += (hash(gl_FragCoord.xy + fract(u_Time) * 91.0) - 0.5) * 0.010;
    OutColor = vec4(vec3(col) * vec3(0.985, 0.985, 1.0), 1.0);
}
`;
