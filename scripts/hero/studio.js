// Offline shoot. Coordinates are calibrated against the 1774 × 887 background plates.
// This scene is never shipped to the browser.
import * as T from '/three.module.js'
const width = 1774,
  height = 887,
  cx = 887,
  cy = 356,
  focal = 1320,
  vanishing = 2580
const source = ['walnut', 'ash', 'sand', 'graphite', 'inside']
const textures = await Promise.all(
  source.map((name) => new T.TextureLoader().loadAsync('/' + name + '.webp')),
)
// Oblique door textures must retain their grain as the panel turns edge-on.
for (const tex of textures) tex.anisotropy = 8
const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
renderer.setSize(1776, 888)
document.body.appendChild(renderer.domElement)
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(1, 2, 1600, 14000)
const projection = camera.projectionMatrix
// Keep depth precision near the cabinet. A 1-unit near plane loses about
// two scene units of precision at the hinge line on a 24-bit depth buffer.
const k = camera.near / focal
projection.makePerspective(-cx * k, cx * k, cy * k, (cy - height) * k, camera.near, camera.far)
camera.projectionMatrixInverse.copy(projection).invert()
const point = (x, y, d) => new T.Vector3(((x - cx) * d) / focal, ((cy - y) * d) / focal, -d)
const depth = (x) => (5000 * (vanishing - 750)) / (vanishing - x)
const floorY = (x) => cy + ((731 - cy) * (vanishing - x)) / (vanishing - 750)
const yaw = Math.atan2(focal, vanishing - cx)
const time = { value: 0 }
const reveal = { value: 0 }
const shadow = Array.from({ length: 4 }, () => new T.Vector4())
const uniforms = { time, reveal, shadow: { value: shadow }, original: { value: projection.clone() } }
textures.forEach((value, i) => (uniforms['tex' + i] = { value }))
const vertexShader = `
varying vec3 uvw;
varying vec3 world;
uniform mat4 original;
uniform mat4 rest;
void main(){
 world=(modelMatrix*vec4(position,1.)).xyz;
 vec4 p=original*rest*vec4(position,1.);
 uvw=vec3(.5*(p.xy+p.ww),p.w);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const shaders = `
uniform sampler2D tex0,tex1,tex2,tex3,tex4;
uniform float time,reveal;
varying vec3 uvw;
vec3 materialAt(vec2 uv){
 float px=uv.x*1774.;
 float py=(1.-uv.y)*887.;
 // Progress by joinery bay. Cabinet faces change first, then the open shelving.
 float phase = px<882.?0.:px<980.?.13:px<1068.?.24:px<1158.?.35:px<1338.?.46:px<1505.?.56:.66;
 float onset = phase + .10*(1.-uv.y);
 float t=time-onset;
 vec3 walnut=texture2D(tex0,uv).rgb;
 vec3 color=mix(walnut,texture2D(tex1,uv).rgb,smoothstep(4.65,5.08,t));
 color=mix(color,texture2D(tex2,uv).rgb,smoothstep(6.95,7.38,t));
 color=mix(color,texture2D(tex3,uv).rgb,smoothstep(9.25,9.68,t));
 color=mix(color,walnut,smoothstep(11.55,11.98,t));
 // Only the millwork changes finish. Hold the foreground (armchair,
 // cup, books, table and floor) on the original plate for all four looks.
 float weight=smoothstep(738.,744.,px)*(1.-smoothstep(1562.,1569.,px));
 weight*=1.-smoothstep(-2.,1.,py-(731.-.201*(px-750.)));
 vec2 chair=(vec2(px,py)-vec2(1649.,570.))/vec2(179.,67.);
 weight*=smoothstep(.984,1.01,length(vec2(chair.x,min(0.,chair.y))));
 float u=px-1418.7;
 float cup=max(abs(u)-20.,582.4+.007*u*u-py);
 float handle=length(vec2(px-1442.,py-597.))-9.;
 weight*=smoothstep(-1.,1.,min(cup,handle));
 return mix(walnut,color,weight);
}`
// Two adjoining walls and the floor share a common horizon and texture projector.
const xs = [0, 744, 1158, 1572, width]
for (let i = 1; i < xs.length; i++) {
  const pts = []
  for (const x of [xs[i - 1], xs[i]]) {
    const z = depth(Math.max(744, x))
    const ground = cy + ((floorY(750) - cy) * 5000) / z
    for (const [y, d] of [
      [0, z],
      [ground, z],
      [height, (z * (ground - cy)) / (height - cy)],
    ])
      pts.push(...point(x, y, d).toArray())
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  geo.setIndex([0, 1, 3, 3, 1, 4, 1, 2, 4, 4, 2, 5])
  const mat = new T.ShaderMaterial({
    uniforms: { ...uniforms, rest: { value: new T.Matrix4() } },
    vertexShader,
    side: T.DoubleSide,
    fragmentShader:
      shaders +
      `
 varying vec3 world;
 uniform vec4 shadow[4];
 void main(){
  vec2 uv=uvw.xy/uvw.z;
  vec2 p=vec2(uv.x*1774.,(1.-uv.y)*887.);
  vec3 base=materialAt(uv);
  if(p.x>749. && p.x<1157. && p.y<731.-.205*(p.x-750.)){
    vec3 inside=texture2D(tex4,uv).rgb;
    float dist=min(min(abs(p.x-749.),abs(p.x-980.)),abs(p.x-1157.));
    float led=mix(.33,1.,smoothstep(.0,.70,reveal));
    float shade=mix(.58,1.,smoothstep(0.,25.,dist));
    float toe=731.-.205*(p.x-750.)-p.y;
    base=mix(vec3(.105,.058,.035),inside*shade*led,smoothstep(1.,5.,toe));
  }
  float light=exp(-pow(length((p-vec2(955.,725.))/vec2(240.,68.)),2.));
  base+=reveal*light*vec3(.019,.011,.005);
  if(world.y< -1419.){
   float occlusion=0.;
   for(int j=0;j<4;j++){
    vec2 delta=shadow[j].zw-shadow[j].xy;
    vec2 pos=world.xz-shadow[j].xy;
    float t=clamp(dot(pos,delta)/dot(delta,delta),0.,1.);
    float d=distance(pos,delta*t);
    float ambient=.56*exp(-d/37.)+.28*exp(-d/130.);
    occlusion=max(occlusion,ambient);
   }
   base*=1.-reveal*occlusion;
  }
  gl_FragColor=vec4(base,1.);
 }`,
  })
  scene.add(new T.Mesh(geo, mat))
}
const edge = new T.MeshBasicMaterial({ color: 0x493021 }),
  dark = new T.MeshBasicMaterial({ color: 0x26170f })
const hinges = []
const seams = [747, 881, 977, 1065, 1153]
for (let i = 0; i < 4; i++) {
  const sign = i % 2 === 0 ? 1 : -1
  const a = seams[i],
    b = seams[i + 1],
    x = sign > 0 ? a : b
  const anchor = point(x, cy, depth(x))
  const group = new T.Group()
  // Pivot on the *front* corner, leaving the full slab behind the axis.
  // Each central leaf now sweeps its own half-space, even at full extension.
  const thickness = 20,
    gap = 5
  group.position
    .copy(anchor)
    .addScaledVector(new T.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), thickness + 6)
  group.position.addScaledVector(new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), (sign * gap) / 2)
  group.rotation.y = yaw
  scene.add(group)
  const span = point(a, cy, depth(a)).distanceTo(point(b, cy, depth(b)))
  const low = point(750, 731, 5000).y,
    high = 2000
  const open = { value: 0 },
    rest = { value: new T.Matrix4() }
  // Keep the photographic seams and pulls off the moving panels. The actual
  // reveals and handles come from separate geometry and cast their own silhouette.
  const inset = new T.Vector2((a + (sign > 0 ? 7 : 12)) / width, (b - (sign > 0 ? 5 : 1)) / width)
  const face = new T.ShaderMaterial({
    uniforms: { ...uniforms, rest, open, inset: { value: inset } },
    vertexShader,
    fragmentShader:
      shaders +
      `
 uniform float open;uniform vec2 inset;
 void main(){
  vec2 uv=uvw.xy/uvw.z;
  uv.x=clamp(uv.x,inset.x,inset.y);
  vec3 c=materialAt(uv);
  float rim=smoothstep(.02,.86,open);
  gl_FragColor=vec4(c*(1.-.39*rim)+rim*vec3(.018,.009,.005),1.);
 }`,
  })
  const rear = new T.ShaderMaterial({
    uniforms: { ...uniforms },
    vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 v;uniform sampler2D tex0;
 void main(){
  vec3 c=texture2D(tex0,vec2(.426+.040*v.x,.18+.78*v.y)).rgb;
  gl_FragColor=vec4(c*mix(.47,.95,v.x),1.);
 }`,
  })
  const panel = new T.Mesh(new T.BoxGeometry(span - gap, high - low, thickness), [
    edge,
    edge,
    edge,
    dark,
    face,
    rear,
  ])
  panel.position.set((sign * (span - gap)) / 2, (high + low) / 2, -thickness / 2)
  group.add(panel)
  panel.updateWorldMatrix(true, false)
  rest.value.copy(panel.matrixWorld)
  const handleTop = i < 2 ? -85 : -144
  const pull = new T.Mesh(new T.BoxGeometry(14, handleTop - low - 8, 20), [
    edge,
    dark,
    edge,
    dark,
    dark,
    dark,
  ])
  pull.position.set(sign * (span - gap - 7), (low + 8 + handleTop) / 2, 10)
  group.add(pull)
  hinges.push({ group, open, sign, span })
}
const smooth = (a) => (a <= 0 ? 0 : a >= 1 ? 1 : a * a * a * (10 + a * (-15 + 6 * a)))
const fps = 60
// Use a zoom lens with sensor shift. The original nodal point must stay
// fixed: the background contains objects crossing the floor/wall join.
// For every depth the projected coordinates are scaled identically about
// the image centre, then translated. Doors retain their actual 3D projection.
function lens(zoom, dx, dy) {
  const p = projection.copy(uniforms.original.value).elements
  p[0] *= zoom
  p[5] *= zoom
  p[8] = p[8] * zoom - (2 * dx) / width
  p[9] = p[9] * zoom + (2 * dy) / height
  camera.projectionMatrixInverse.copy(projection).invert()
}
function expose(t) {
  time.value = t
  const angle = (t * 2 * Math.PI) / 13
  const sweep = (1 - Math.cos(angle)) * 0.5
  const detail = smooth(t / 2.95) - smooth((t - 2.95) / 3.45)
  const grain = smooth((t - 6.15) / 3.25) - smooth((t - 9.4) / 3.6)
  lens(
    1 + 0.084 * detail + 0.03 * sweep + 0.035 * grain,
    32 * detail - 16 * grain + 4 * sweep,
    8 * detail - 4 * grain,
  )
  reveal.value = smooth((t - 0.26) / 1.44) - smooth((t - 3.08) / 1.39)
  hinges.forEach(({ group, sign, open, span }, i) => {
    const start = [0.2, 0.31, 0.57, 0.67][i]
    const end = [3.04, 3.1, 2.77, 2.86][i]
    const amount = smooth((t - start) / 1.52) - smooth((t - end) / 1.5)
    open.value = amount
    group.rotation.y = yaw - sign * amount * [2.25, 1.5, 1.5, 1.81][i]
    const { x, z } = group.position
    shadow[i].set(
      x,
      z,
      x + sign * span * Math.cos(group.rotation.y),
      z - sign * span * Math.sin(group.rotation.y),
    )
  })
  renderer.render(scene, camera)
}
// Integrate a 210 degree shutter in time. MSAA alone only smooths spatial edges.
// Spend the extra samples while the hardware is in motion.
const output = document.createElement('canvas')
output.width = 1776
output.height = 888
const film = output.getContext('2d', { alpha: false })
window.frame = (t) => {
  const samples = t > 0.18 && t < 4.64 ? 5 : 1
  for (let i = 0; i < samples; i++) {
    expose(t + (((i + 0.5) / samples - 0.5) * 210) / (360 * fps))
    film.globalAlpha = 1 / (i + 1)
    film.drawImage(renderer.domElement, 0, 0)
  }
  return output.toDataURL('image/jpeg', 0.98).split(',')[1]
}
window.frame(0)
