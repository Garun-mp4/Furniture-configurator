import * as T from 'three'
import type { Lighting } from '../core/model'

type View = Lighting['outside']

// Distances in metres. All openings along one wall share the same exterior,
// so walking across a mullion or from one window to another preserves perspective.
const vertexShader = `
  uniform float offsetX;
  varying vec3 pane, ray, directionWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position,1.);
    directionWorld = (world.xyz - cameraPosition) * .001;
    ray = directionWorld * mat3(modelMatrix);
    pane = vec3((position.x + offsetX) * .001, world.y * .001, 0.);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`
const fragmentShader = `
  varying vec3 pane, ray, directionWorld;
  uniform sampler2D scenery, foliage;
  uniform bool ready, planted;
  uniform int kind;
  uniform float brightness;

  // Intersect a horizontal ray with the distant cylindrical backdrop.
  float reach(vec2 origin, vec2 dir, float radius) {
    float b = dot(origin,dir);
    return sqrt(max(0.,b*b + radius*radius - dot(origin,origin))) - b;
  }

  vec3 landscape(bool water) {
    vec3 dir = ray / max(length(ray.xz),.001);
    float radius = water ? 130. : 19.;
    // Keep straight lines parallel across the front of the building, then
    // bend the scene out of view instead of stretching it at grazing angles.
    float flatness = smoothstep(.56,.86,-dir.z);
    float travel = mix(reach(pane.xz,dir.xz,radius), radius/max(.001,-dir.z),flatness);
    vec3 hit = pane + dir * travel;
    float height = water ? 118. : 17.;
    float ground = water ? -12. : -3.;
    float curb = kind==4 ? .34 : water ? .37 : .20;
    float v = curb + (hit.y-ground)/height;
    float depth = radius;
    if (hit.y < ground) {
      // Project the asphalt / water onto a horizontal surface, meeting
      // the vertical facade at the kerb. Movement reveals the near ground.
      hit = pane + dir * ((ground-pane.y)/min(-.001,dir.y));
      depth = max(.5,mix(length(hit.xz),-hit.z,flatness));
      v = curb + (ground-1.6)/height * (radius/depth-1.);
      if (v < 0.) v = abs(mod(v+.13,.26)-.13);
    }
    float u = .5 + mix(atan(hit.x,-hit.z),hit.x/depth,flatness) * .54;
    vec3 color = texture2D(scenery,vec2(u,clamp(v,.002,.998))).rgb;
    vec3 sky = kind==4 ? vec3(.002,.012,.08) : vec3(.55,.78,.99);
    color = mix(color, sky, smoothstep(.91,1.02,v));
    return color;
  }

  vec3 panorama() {
    vec3 dir = directionWorld / max(length(directionWorld.xz),.001);
    vec3 start = cameraPosition * .001 + directionWorld;
    float radius = kind==3 ? 17. : 12.;
    float travel = reach(start.xz,dir.xz,radius);
    vec3 p = start + dir * travel;
    float turn = kind==3 ? -.18 : .86;
    vec2 uv = vec2(atan(p.z,p.x)/6.2831853+turn,
       atan(p.y-1.6,max(.001,length(p.xz)))/3.14159265+.51);
    // The azimuth wraps by one full turn. Ignore that jump for mip selection.
    vec2 dx=dFdx(uv), dy=dFdy(uv);
    dx.x-=round(dx.x);
    dy.x-=round(dy.x);
    return textureGrad(scenery,uv,dx,dy).rgb;
  }
  void main() {
    vec3 color = vec3(.75,.85,.98);
    if (ready) {
      color = kind==2 || kind==3 ? panorama() : landscape(kind!=0);
      if (planted) {
        // A separate row of trees on the near pavement, 5 m from the wall.
        vec2 tree = pane.xy + ray.xy * (5. / max(.001,-ray.z));
        float x = mod(tree.x + 9.5, 11.) - 5.5;
        vec2 uv = vec2(.5+x/6.4,(tree.y+3.)/9.6);
        vec4 leaves = texture2D(foliage,clamp(uv,0.,1.));
        float edge = min(uv.x,1.-uv.x);
        color = mix(color, leaves.rgb, leaves.a * smoothstep(0.,.04,edge) *
          smoothstep(0.,.02,uv.y)*(1.-smoothstep(.97,1.,uv.y)));
      }
    }
    gl_FragColor = vec4(color*brightness,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const kinds: Record<View, number> = { brooklyn: 0, lake: 1, forest: 2, city: 3, night: 4 }
export function exterior(invalidate: () => void) {
  const uniforms = {
    scenery: { value: null as T.Texture | null },
    foliage: { value: null as T.Texture | null },
    planted: { value: false },
    ready: { value: false },
    kind: { value: 0 },
    brightness: { value: 1 },
  }
  let active: View | undefined
  let started = 0
  const maps = new Map<string, T.Texture>()
  function load(name: View | 'tree') {
    if (maps.has(name)) return
    const tex = new T.TextureLoader().load(
      '/interiors/views/' + name + '.webp',
      () => {
        if (maps.get(name) !== tex) return
        update()
        invalidate()
      },
      undefined,
      () => {
        if (maps.get(name) === tex) maps.delete(name)
      },
    )
    tex.colorSpace = T.SRGBColorSpace
    if (name !== 'tree')
      tex.wrapS = name === 'city' || name === 'forest' ? T.RepeatWrapping : T.MirroredRepeatWrapping
    maps.set(name, tex)
  }
  function update() {
    const photo = active && maps.get(active)
    const tree = active !== 'night' && maps.get('tree')
    uniforms.scenery.value = photo?.image ? photo : null
    uniforms.foliage.value = tree && tree.image ? tree : null
    uniforms.planted.value = !!uniforms.foliage.value
    uniforms.ready.value = !!uniforms.scenery.value
  }
  return {
    material(offsetX: number) {
      return new T.ShaderMaterial({
        uniforms: { ...uniforms, offsetX: { value: offsetX } },
        vertexShader,
        fragmentShader,
      })
    },
    get loading() {
      // Avoid recording the sky placeholder after a quick change of view.
      // Still allow the tour to start when an external texture cannot be read.
      return performance.now() - started < 1250 && [...maps.values()].some((map) => !map.image)
    },
    set(view: View | undefined, daylight: number) {
      uniforms.brightness.value = view === 'night' ? 0.85 : 0.07 + 2.35 * daylight
      if (view === active) return
      active = view
      started = performance.now()
      // Retain only the selected environment and its foreground on the GPU.
      for (const [name, tex] of maps) {
        if (name === view || (name === 'tree' && view && view !== 'night')) continue
        tex.dispose()
        maps.delete(name)
      }
      if (view) {
        uniforms.kind.value = kinds[view]
        load(view)
        if (view !== 'night') load('tree')
      }
      update()
    },
    dispose() {
      maps.forEach((tex) => tex.dispose())
      maps.clear()
    },
  }
}
